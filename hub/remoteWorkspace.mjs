// Executed over SSH using the selected remote Node. Only a fixed operation vocabulary is accepted.
import { realpath, readdir, readFile, stat, lstat, open, access, rename, unlink } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import { join, resolve, relative, dirname, isAbsolute, sep } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { constants } from 'node:fs'
import { homedir } from 'node:os'
const execute = promisify(execFile)
class UnconfirmedPush extends Error {}
const input = JSON.parse(Buffer.from(process.argv[2] ?? process.argv[1], 'base64').toString('utf8'))
const localGit = process.argv[3] === '--local-git'
const fileEditLimit = 128 * 1024
const run = async (bin,args,cwd) => (await execute(bin,args,{cwd,timeout:15000,maxBuffer:8*1024*1024,env:{...process.env,GIT_OPTIONAL_LOCKS:'0',LC_ALL:'C'}})).stdout
let git = (args) => run('git',['-c','core.hooksPath=/dev/null','-c','core.fsmonitor=false',...args],input.directory)
const ignored = new Set(['.git','node_modules','target','.venv','dist'])
const visible = name => !name.startsWith('.') && !ignored.has(name)

async function editableFile(root, path) {
  if (typeof path !== 'string' || path.split('/').some(part => !part || part === '.' || part === '..' || part.toLowerCase() === '.git')) {
    throw Error('Choose an existing file inside the selected folder.')
  }
  const file = join(root, path)
  if (await realpath(file) !== file) throw Error('Symbolic links cannot be edited.')
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = await handle.stat()
    if (!info.isFile()) throw Error('Choose a regular file.')
    const bytes = Buffer.alloc(fileEditLimit + 1)
    let length = 0
    while (length < bytes.length) {
      const { bytesRead } = await handle.read(bytes, length, bytes.length - length, length)
      if (!bytesRead) break
      length += bytesRead
    }
    if (length > fileEditLimit) throw Error('Files over 128 KB can be opened in your external editor.')
    const content = bytes.subarray(0, length)
    let text
    try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(content) }
    catch { throw Error('Only UTF-8 text files can be edited.') }
    if (text.includes('\0')) throw Error('Only text files can be edited.')
    const bom = text.startsWith('\uFEFF') ? '\uFEFF' : ''
    text = text.slice(bom.length)
    const newline = text.includes('\r\n') ? '\r\n' : '\n'
    const normalized = text.replaceAll('\r\n', '\n')
    if (normalized.includes('\r') || (newline === '\r\n' && text.replaceAll('\r\n', '').includes('\n'))) {
      throw Error('This file’s line endings require an external editor.')
    }
    return { file, text: normalized, hash: fileHash(content), info, bom, newline }
  } finally { await handle.close() }
}

// Returns a regular, non-linked project file as base64; the 32 MiB SSH reply buffer bounds `limit`.
async function projectBytes(root, path, extension, limit, kind) {
  if (typeof path !== 'string' || !extension.test(path) ||
      path.split('/').some(part => !part || part === '.' || part === '..' || part === '.git')) {
    throw Error(`Choose a ${kind} inside the selected folder.`)
  }
  const file = join(root, path)
  if (await realpath(file) !== file) throw Error(`The ${kind} path cannot be a symbolic link.`)
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = await handle.stat()
    const tooLarge = `The ${kind} exceeds the ${limit / 1024 / 1024} MB preview limit.`
    if (!info.isFile()) throw Error(`Choose a regular ${kind} file.`)
    if (info.size > limit) throw Error(tooLarge)
    const chunks = []
    for await (const chunk of handle.createReadStream({ start: 0, end: limit, autoClose: false })) chunks.push(chunk)
    const bytes = Buffer.concat(chunks)
    if (bytes.length > limit) throw Error(tooLarge)
    return bytes
  } finally { await handle.close() }
}

async function projectPdf(root, path) {
  const bytes = await projectBytes(root, path, /\.pdf$/i, 16 * 1024 * 1024, 'PDF')
  if (!bytes.subarray(0, 1024).includes('%PDF-')) throw Error('This file does not contain a PDF document.')
  return bytes.toString('base64')
}

function fileHash(bytes) { return createHash('sha256').update(bytes).digest('hex') }

async function editFile(root) {
  const current = await editableFile(root, input.path)
  if (input.command === 'project_edit_file') return { text: current.text, hash: current.hash }
  const conflict = () => Error('The file changed on disk. Your draft is still open.')
  if (current.hash !== input.expectedHash) throw conflict()
  const chunks = []
  let length = 0
  for await (const chunk of process.stdin) {
    length += chunk.length
    if (length > fileEditLimit) throw Error('The edited file exceeds 128 KB.')
    chunks.push(chunk)
  }
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks))
  if (/[\r\0]/.test(text)) throw Error('The edit contains unsupported characters.')
  const bytes = Buffer.from(current.bom + text.replaceAll('\n', current.newline))
  if (bytes.length > fileEditLimit) throw Error('The edited file exceeds 128 KB.')
  await access(current.file, constants.W_OK)
  const temporary = join(dirname(current.file), `.helios-edit-${randomUUID()}`)
  const handle = await open(temporary, 'wx', 0o600)
  try {
    try {
      await handle.writeFile(bytes)
      await handle.chmod(current.info.mode & 0o777)
      await handle.sync()
    } finally { await handle.close() }
    const latest = await editableFile(root, input.path)
    if (latest.hash !== current.hash || latest.info.ino !== current.info.ino || latest.info.mode !== current.info.mode) throw conflict()
    await rename(temporary, current.file)
    return fileHash(bytes)
  } finally { await unlink(temporary).catch(() => {}) }
}
// main, master, and each remote's HEAD target, matching the desktop's protected_branch_names.
async function protectedBranches(git, strict = false) {
  const names = ['main', 'master']
  const raw = strict
    ? await git(['for-each-ref', '--format=%(refname)%00%(symref)', 'refs/remotes'])
    : await git(['for-each-ref', '--format=%(refname)%00%(symref)', 'refs/remotes']).catch(() => '')
  for (const line of raw.split('\n')) {
    const [ref, target] = line.split('\0')
    const prefix = ref?.endsWith('/HEAD') && ref.slice(0, -4)
    if (prefix && target?.startsWith(prefix)) names.push(target.slice(prefix.length))
  }
  return names
}

async function branchMergeStatus(git, branch) {
  const read = async args => (await git(args).catch(() => '')).trim()
  const ancestor = async (older, newer) => Boolean(older && newer) &&
    git(['merge-base', '--is-ancestor', older, newer]).then(() => true, () => false)
  const commit = ref => read(['rev-parse', '--verify', '--quiet', ref + '^{commit}'])
  const row = (head, state) => `@branch\t${head}\t${state}\n`
  const ref = 'refs/heads/' + branch
  if (!(await git(['check-ref-format', ref]).then(() => true, () => false)) ||
    await read(['rev-parse', '--is-inside-work-tree']) !== 'true') return row('', 'unknown')
  const remotes = (await read(['remote'])).split('\n').filter(Boolean)
  const remote = remotes.includes('origin') ? 'origin' : remotes.length === 1 ? remotes[0] : ''
  const prefix = `refs/remotes/${remote}/`
  const remoteHead = remote ? await read(['symbolic-ref', '--quiet', prefix + 'HEAD']) : ''
  let head = await commit(ref)
  const remoteTip = remote ? await commit(prefix + branch) : ''
  if (!head || await ancestor(head, remoteTip)) head = remoteTip
  else if (remoteTip && !(await ancestor(remoteTip, head))) return row('', 'unknown')
  if (!head) return row('', 'missing')
  if (await read(['symbolic-ref', '--quiet', 'HEAD']) === ref) {
    const status = await git(['status', '--porcelain']).catch(() => null)
    if (status === null) return row('', 'unknown')
    if (status) return row(head, 'dirty')
  }
  let base = remoteHead.startsWith(prefix) ? remoteHead.slice(prefix.length) : ''
  if (!base) {
    if (remotes.length && !remote) return row(head, 'unknown')
    const basePrefix = remote ? prefix : 'refs/heads/'
    const candidates = await Promise.all(['main', 'master'].map(name => commit(basePrefix + name)))
    if (candidates.filter(Boolean).length !== 1) return row(head, 'unknown')
    base = candidates[0] ? 'main' : 'master'
  }
  if (branch === base) return row(head, 'default')
  let baseHead = remote ? await commit(prefix + base) : ''
  const localBase = await commit('refs/heads/' + base)
  if (!baseHead || await ancestor(baseHead, localBase)) baseHead = localBase
  if (!baseHead) return row(head, 'unknown')
  if (!(await ancestor(head, baseHead))) return row(head, 'open')
  const parents = await read(['log', '--first-parent', '--ancestry-path', '--merges', '--format=%P', head + '..' + baseHead])
  const merged = parents.split('\n').some(line => line.split(' ').slice(1).includes(head))
  // A fast-forward needs evidence that the branch advanced from its initial tip.
  const start = (await read(['reflog', 'show', '--format=%H', ref])).split('\n').at(-1)
  return row(head, merged || (start !== head && await ancestor(start, head)) ? 'merged' : 'unknown')
}
async function ignoredPaths(root, entries) {
  if (!entries.length) return new Set()
  const request = execute('git', ['check-ignore', '-z', '--stdin'], {cwd:root, timeout:5000, maxBuffer:8*1024*1024})
  request.child.stdin.on('error', () => {})
  request.child.stdin.end(entries.map(({path, directory}) => './' + path + (directory ? '/' : '') + '\0').join(''))
  const {stdout} = await request.catch(() => ({stdout:''}))
  return new Set(stdout.split('\0').filter(path => path.startsWith('./')).map(path => path.slice(2).replace(/\/$/, '')))
}

async function mentionSearch(root, query, limit, typed) {
  let folders = [''], visited = 0
  const matches = []
  while (folders.length && visited < limit) {
    const candidates = []
    level: for (const folder of folders) {
      const entries = await readdir(join(root, folder), {withFileTypes:true}).catch(error => {
        if (!folder) throw error
        return []
      })
      for (const entry of entries) {
        const browseable = typed ? !ignored.has(entry.name) && !(folder === '.claude' && entry.name === 'worktrees') : visible(entry.name)
        if (!browseable || !(entry.isFile() || entry.isDirectory())) continue
        candidates.push({path: folder ? folder + '/' + entry.name : entry.name, directory: entry.isDirectory()})
        if (candidates.length + visited === limit) break level
      }
    }
    visited += candidates.length
    folders = []
    const excluded = typed ? new Set() : await ignoredPaths(root, candidates)
    for (const {path, directory} of candidates) {
      if (excluded.has(path)) continue
      if (directory) folders.push(path)
      const candidate = typed && !query.includes('/') ? path.split('/').at(-1) : path
      if (typed ? candidate.toLowerCase().startsWith(query) : candidate.toLowerCase().includes(query)) {
        matches.push({path, directory, line:null, excerpt:null})
      }
    }
  }
  const name = entry => entry.path.split('/').at(-1).toLowerCase()
  matches.sort((a, b) => Number(b.directory) - Number(a.directory) ||
    Number(name(b) === query) - Number(name(a) === query) ||
    Number(name(b).startsWith(query)) - Number(name(a).startsWith(query)) || a.path.localeCompare(b.path))
  let foldersFound = 0, filesFound = 0
  const entries = matches.filter(match => match.directory ? ++foldersFound <= 100 : ++filesFound <= 100)
  return {entries, limited:visited === limit || entries.length < matches.length}
}

async function searchPaths(root, limit) {
  const pending = ['']
  const paths = []
  let visited = 0
  for (const folder of pending) {
    const entries = await readdir(join(root, folder), {withFileTypes:true}).catch(error => {
      if (!folder) throw error
      return []
    })
    for (const entry of entries) {
      if (++visited > limit) return { paths, limited: true }
      if (ignored.has(entry.name)) continue
      const path = folder ? folder + '/' + entry.name : entry.name
      if (entry.isFile()) paths.push(path)
      if (entry.isDirectory()) pending.push(path)
    }
  }
  return { paths, limited: false }
}
async function main() {
  if (localGit && input.command !== 'project_git_action') throw Error('Unsupported local Git action')
  if (input.command === 'health') {
    if (process.platform !== 'linux') throw Error('This workspace adapter supports Linux devices')
    await run('git', ['--version'])
    return {}
  }
  if (input.command === 'deviceIdentity') {
    const file = join(homedir(), '.helios', 'devices', input.coordinatorId, 'connection.json')
    const config = await readFile(file, 'utf8').then(JSON.parse, () => null)
    if (!config?.port) return null
    const health = await fetch(`http://127.0.0.1:${config.port}/device/health`, { headers: { Authorization: `Bearer ${config.token}` }, signal: AbortSignal.timeout(5000) })
      .then(response => response.ok ? response.json() : null, () => null)
    return health?.deviceId ?? null
  }
  const root=await realpath(input.directory)
  if(input.restrictRoot && root!==input.directory) throw Error('The registered folder has moved')
  if (input.command === 'project_edit_file' || input.command === 'project_save_file') return editFile(root)
  if (input.command === 'project_pdf') return projectPdf(root, input.path)
  if (input.command === 'project_model') return (await projectBytes(root, input.path, /\.(?:stl|3mf|obj|glb)$/i, 20 * 1024 * 1024, 'model')).toString('base64')
  if (input.command === 'project_office') return (await projectBytes(root, input.path, /\.(?:xlsx|pptx)$/i, 16 * 1024 * 1024, 'Office document')).toString('base64')
  // Keep Git discovery inside a copied project even if its parent is a repository.
  if (!localGit && await stat(resolve(root, '.helios/copy-source')).then(info => info.isFile(), () => false)) {
    process.env.GIT_CEILING_DIRECTORIES = dirname(root)
  }
  const phonePrivate = path => path.split('/').some(part => /^(?:\.git$|\.ssh$|\.env)/i.test(part))
  const safe=async(path='',missing=false)=>{
    if(typeof path!=='string'||path.includes('\0')) throw Error('Invalid workspace path')
    if (input.phone && (phonePrivate(path) || path.split('/').includes('..') || isAbsolute(path))) throw Error('Choose a file inside this checkout.')
    const file=resolve(root,path)
    const canonical=await realpath(file).catch(e=>{if(missing&&e.code==='ENOENT')return file;throw e})
    if (input.phone && phonePrivate(canonical)) throw Error('This path is private.')
    const rel=relative(root,canonical)
    if(rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel))throw Error('Path is outside the selected workspace')
    return canonical
  }
  const text = async (path, limit = 131072) => {
    const file = await safe(path)
    const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      if (!(await handle.stat()).isFile()) throw Error('Choose a regular file')
      const buffer = Buffer.alloc(limit + 1)
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
      const truncated = bytesRead > limit
      const bytes = buffer.subarray(0, Math.min(bytesRead, limit))
      if (buffer.subarray(0, bytesRead).includes(0)) return { text: null, truncated }
      if (!input.phone) return { text: bytes.toString('utf8'), truncated }
      // A truncated preview may end inside a UTF-8 character.
      try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: truncated }), truncated } }
      catch { return { text: null, truncated } }
    } finally { await handle.close() }
  }
  if (input.command === 'context' || input.command === 'project_changes') {
    const repository = await git(['rev-parse', '--is-inside-work-tree']).catch(error => {
      if (error.code === 'ENOENT' || error.stderr?.includes('not a git repository')) return ''
      throw error
    })
    if (repository.trim() !== 'true') {
      if (input.command === 'context') return { directory: root, repository: false }
      return { repository: false, branch: null, detached: false, has_staged: false, entries: [], total_files: 0, truncated: false, totals: null }
    }
  }
  if(input.command==='context')return {directory:root,branch:(await git(['symbolic-ref','--quiet','--short','HEAD']).catch(()=> '')).trim() || undefined,head:(await git(['rev-parse','HEAD'])).trim(),status:(await git(['status','--porcelain'])).slice(0,5000),diff:(await git(['diff','--stat'])).slice(0,3000)}
  if(input.command==='project_files') {
    if (input.exact === true) {
      const parts = typeof input.path === 'string' && input.path.split('/')
      if (!parts || parts.some(part => !part || part === '.' || part === '..' || part === '.git')) throw Error('Choose a path inside the project')
      const path = await safe(input.path)
      if (path !== join(root, input.path)) throw Error('The path cannot be a symbolic link')
      const info = await stat(path)
      if (!info.isFile() && !info.isDirectory()) throw Error('Choose a file or folder')
      return {entries: [], truncated: false, exact_match: {name: parts.at(-1), directory: info.isDirectory()}}
    }
    const directory = await safe(input.path)
    const contents = await readdir(directory, {withFileTypes:true})
    if (input.phone) {
      const entries = contents.filter(entry => !phonePrivate(entry.name) && (entry.isDirectory() || entry.isFile()))
      return { entries: entries.slice(0, 500).map(entry => ({ name: entry.name, directory: entry.isDirectory() })), truncated: entries.length > 500 }
    }
    const entries = contents.filter(entry => input.visible === true
      ? visible(entry.name) && (entry.isDirectory() || entry.isFile()) : entry.name !== '.git').slice(0,500)
    const excluded = input.visible === true && await ignoredPaths(directory, entries.map(entry => ({path:entry.name, directory:entry.isDirectory()})))
    return {entries:entries.map(entry => ({name:entry.name, directory:entry.isDirectory(), ignored:ignored.has(entry.name) || Boolean(excluded && excluded.has(entry.name))})), truncated:contents.length>500}
  }
  if(input.command==='project_file') {
    await safe(input.path,true)
    if(input.staged){const t=await git(['show',':./'+input.path]);return {text:t.includes('\0')?null:t.slice(0,131072),truncated:t.length>131072}}
    // Notebooks embed their outputs, so a notebook preview reads the whole file up to 16 MiB.
    return text(input.path,input.notebook===true?16*1024*1024:131072)
  }
  if(input.command==='chat_image'){const path=await safe(input.path),info=await stat(path);if(!info.isFile()||info.size>8*1024*1024)throw Error('Image is unavailable or exceeds 8 MB');const b=await readFile(path);if(b.length>8*1024*1024)throw Error('Image exceeds 8 MB');return [...b]}
  if (input.command === 'project_history' || input.command === 'project_diff' && input.commit != null) {
    if (input.commit == null) {
      const name = input.branch ?? (await git(['symbolic-ref', '--quiet', '--short', 'HEAD'])).trim()
      if (typeof name !== 'string' || !name) throw Error('Choose a branch.')
      const branch = 'refs/heads/' + name
      await git(['check-ref-format', branch])
      let base = (await git(['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD']).catch(() => '')).trim()
      if (!base) base = (await git(['for-each-ref', '--format=%(refname)', 'refs/heads/main', 'refs/heads/master'])).split('\n')[0]
      const baseName = base.replace(/^refs\/(?:heads|remotes\/origin)\//, '')
      return git(['log', '--first-parent', '-50', '--format=%H%x09%s', branch, ...(base && baseName !== name ? ['^' + base] : []), '--', '.'])
    }
    if (typeof input.commit !== 'string' || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(input.commit)) throw Error('Invalid commit ID')
    const args = ['--literal-pathspecs', 'show', '--format=', '--diff-merges=first-parent', '--no-renames', '--no-ext-diff', '--no-textconv', '--no-color', '--relative']
    const revision = input.commit + '^{commit}'
    if (input.command === 'project_history') return git([...args, '--numstat', '-z', revision, '--', '.'])
    if (typeof input.path !== 'string' || !input.path || input.path.split('/').some(part => !part || part === '..' || part === '.git')) throw Error('Invalid file path')
    const patch = await git([...args, revision, '--', input.path])
    return {patch:patch.slice(0,131072),preview:null,truncated:patch.length>131072}
  }
  if(input.command==='project_diff') {
    await safe(input.path,true);if(input.previousPath)await safe(input.previousPath,true)
    if(input.untracked)return {patch:'',preview:await text(input.path),truncated:false}
    const patch=await git(['diff','--no-ext-diff','--no-textconv','--no-color','--relative',...(input.staged?['--cached']:[]),...(input.fullContext?['--unified=10000']:[]),'--',input.path,...(input.previousPath?[input.previousPath]:[])])
    return {patch:patch.slice(0,131072),preview:null,truncated:patch.length>131072}
  }
  if(input.command==='project_changes') {
    const prefix = (await git(['rev-parse','--show-prefix'])).replace(/\n$/, '')
    const withUpstream = input.includeUpstream === true
    const status = await git(['status', '--porcelain=v1', ...(withUpstream ? ['--branch'] : []), '-z', '--untracked-files=all', '--', '.'])
    const records = status.split('\0').filter(Boolean), entries = []
    let tracking = {}
    if (withUpstream && records[0]?.startsWith('## ')) {
      const header = records.shift().slice(3)
      const unborn = header.startsWith('No commits yet on ') || header.startsWith('Initial commit on ')
      const split = header === 'HEAD (no branch)' ? -1 : header.indexOf('...')
      if (split >= 0) {
        const rest = header.slice(split + 3)
        const bracket = rest.indexOf(' [')
        const upstream = bracket >= 0 ? rest.slice(0, bracket) : rest
        const counts = bracket >= 0 && rest.endsWith(']') ? rest.slice(bracket + 2, -1) : null
        if (upstream) {
          const parts = counts ? counts.split(', ') : []
          if (unborn || parts.includes('gone')) {
            tracking = { upstream }
          } else {
            const ahead = Number(parts.find(part => part.startsWith('ahead '))?.slice(6) ?? 0)
            const behind = Number(parts.find(part => part.startsWith('behind '))?.slice(7) ?? 0)
            tracking = { upstream, ahead, behind }
          }
        }
      }
    }
    for(let i=0;i<records.length;i++){
      const r=records[i],index=r[0],worktree=r[1],file=r.slice(3)
      const previous=index==='R'||index==='C'||worktree==='R'||worktree==='C'?records[++i]:null
      if(!file.startsWith(prefix))continue
      const path=file.slice(prefix.length),previous_path=previous?.startsWith(prefix)?previous.slice(prefix.length):null
      entries.push({path,previous_path,index,worktree,deleted:index==='D'||worktree==='D',staged_counts:null,unstaged_counts:null})
    }
    const visibleEntries = entries.slice(0, 2000)
    if (input.includeStamp === true) await Promise.all(visibleEntries.map(async entry => {
      const info = await lstat(join(root, entry.path), { bigint: true }).catch(() => undefined)
      if (info) entry.worktree_stamp = `${info.mtimeNs}:${info.size}`
    }))
    const byPath = new Map(visibleEntries.map(entry => [entry.path, entry]))
    for (const staged of [true, false]) {
      if (!visibleEntries.some(entry => ![' ', '?'].includes(staged ? entry.index : entry.worktree))) continue
      const stats = await git(['diff', '--numstat', '-z', '--relative', '--find-renames', '--no-ext-diff', '--no-textconv', ...(staged ? ['--cached'] : []), '--', '.'])
      const rows = stats.split('\0')
      for (let i = 0; i < rows.length; i++) {
        const match = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(rows[i])
        if (!match) continue
        // A rename stores its old and new paths as two more NUL-separated fields.
        const path = match[3] || rows[i += 2]
        const entry = byPath.get(path)
        if (entry && match[1] !== '-' && match[2] !== '-') {
          entry[staged ? 'staged_counts' : 'unstaged_counts'] = { additions: Number(match[1]), deletions: Number(match[2]) }
        }
      }
    }
    for (const entry of visibleEntries) {
      if (entry.index !== '?') continue
      const preview = await text(entry.path).catch(() => undefined)
      if (preview?.text != null && !preview.truncated) {
        const lines = preview.text.match(/\n/g)?.length ?? 0
        entry.unstaged_counts = { additions: lines + Number(!!preview.text && !preview.text.endsWith('\n')), deletions: 0 }
      }
    }
    const head = await git(['rev-parse', '--verify', 'HEAD']).catch(() => git(['hash-object', '-t', 'tree', '/dev/null']))
    const summary = await git(['diff', '--shortstat', '--no-ext-diff', '--no-textconv', head.trim(), '--', '.'])
    const totals = { additions: Number(/(\d+) insertions?/.exec(summary)?.[1] ?? 0), deletions: Number(/(\d+) deletions?/.exec(summary)?.[1] ?? 0) }
    const branch = await git(['symbolic-ref', '--quiet', '--short', 'HEAD']).catch(() => null)
    return {repository:true, branch:branch?.trim() ?? (await git(['rev-parse','--short','HEAD'])).trim(), detached:!branch, ...tracking,
      has_staged:entries.some(e => ![' ','?'].includes(e.index)), entries:visibleEntries, total_files:entries.length, truncated:entries.length>2000, totals}
  }
  if (input.command === 'project_branch_prs') {
    const fields = 'headRefName,state,isDraft,isCrossRepository,url,headRefOid,mergedAt'
    const row = '[.headRefName, (if .state == "OPEN" and .isDraft then "draft" else (.state | ascii_downcase) end), .url, .headRefOid, .mergedAt] | @tsv'
    if (input.path?.startsWith('https://github.com/')) return run('gh', ['pr', 'view', input.path, '--json', fields, '--jq', row], root)
    const status = input.mergeStatus === true && input.path ? await branchMergeStatus(git, input.path) : ''
    const origin = (await git(['remote', 'get-url', 'origin']).catch(error => { if (status) return ''; throw error })).trim()
    const prefix = ['https://github.com/', 'git@github.com:', 'ssh://git@github.com/'].find(prefix => origin.startsWith(prefix))
    if (!prefix) return status
    const repo = origin.slice(prefix.length).replace(/\/$/, '').replace(/\.git$/, '')
    const prs = await run('gh', ['pr', 'list', '--repo', 'github.com/' + repo, '--state', 'all', '--limit', '500', ...(input.path ? ['--head', input.path] : []),
      '--json', fields, '--jq', '.[] | select(.isCrossRepository == false) | ' + row], root)
      .catch(error => { if (status) return ''; throw error })
    return status + prs
  }
  if(input.command==='project_branches'){const [refs,remotes,newest]=await Promise.all([git(['for-each-ref','--format=%(refname:short)%00%(refname)','refs/heads','refs/remotes']),git(['remote']),git(['for-each-ref','--sort=-committerdate','--count=5','--format=%(refname)','refs/heads'])]);const local=[],remote=[];for(const line of refs.split('\n')){const [name,ref]=line.split('\0');if(!ref)continue;(ref.startsWith('refs/heads/')?local:remote).push(name)}const recent=newest.split('\n').filter(ref=>ref.startsWith('refs/heads/')).map(ref=>ref.slice(11));return {local,remote,protected_branches:await protectedBranches(git),has_remote:!!remotes.trim(),recent}}
  if(input.command==='project_search') {
    if(typeof input.query!=='string'||input.query.length>1000)throw Error('Invalid search')
    const limit = input.contents ? 2000 : 16000
    const directories = input.directories === true && !input.contents
    const query=input.query.toLowerCase()
    const names = Array.isArray(input.names) ? new Set(input.names) : undefined
    if (directories && !input.paths) {
      return query.trim() ? mentionSearch(root, query.trim(), limit, input.typed === true) : {entries:[], limited:false}
    }
    const collected = input.paths ? { paths: input.paths, limited: false }
      : names ? await searchPaths(root, limit) : await git(['ls-files','-co','--exclude-standard','-z','--','.'])
        .then(value => ({ paths: [...new Set(value.split('\0').filter(Boolean))], limited: false }), () => searchPaths(root, limit))
    const candidates = collected.paths
    const entries=[];let scanned=0
    for(const path of candidates.slice(0,limit)) {
      scanned++;if(entries.length>=200)break
      if(!input.contents){
        if (names ? !names.has(path.split('/').at(-1)) : !path.toLowerCase().includes(query)) continue
        const info=await safe(path).then(file=>stat(file)).catch(()=>null)
        if(info?.isFile()||(directories&&info?.isDirectory()))entries.push({path,line:null,excerpt:null,...(info.isDirectory()?{directory:true}:{})})
        continue
      }
      try {const preview=await text(path);if(!preview.text)continue;const lines=preview.text.split('\n'),line=lines.findIndex(l=>l.toLowerCase().includes(query));if(line>=0)entries.push({path,line:line+1,excerpt:lines[line].slice(0,300)})}catch{}
    }
    return {entries,limited:collected.limited||scanned<candidates.length||entries.length>=200}
  }
  if(input.command==='project_git_action') {
    if (localGit) git = async args => {
      const request = execute('git', ['--no-optional-locks', '--literal-pathspecs', '-c', 'core.fsmonitor=false', '-c', 'core.quotePath=false', ...args], {
        cwd: root, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' }, maxBuffer: 32 * 1024 * 1024,
      })
      request.child.stdin.on('error', () => {})
      request.child.stdin.end()
      return (await request).stdout
    }
    let pushedHead = ''
    async function pushRemote(name) {
      const remotes = (await git(['remote'])).trim().split('\n').filter(Boolean)
      const configured = (await git(['config', '--get', 'branch.' + name + '.remote']).catch(() => '')).trim()
      const remote = remotes.includes(configured) ? configured : remotes.includes('origin') ? 'origin' : remotes.length === 1 ? remotes[0] : null
      if (!remote) throw Error('Configure a Git remote before pushing')
      return { remote, configured }
    }
    async function pushBranch() {
      const branch = (await git(['symbolic-ref', '--quiet', 'HEAD'])).trim()
      const name = branch.replace(/^refs\/heads\//, '')
      const { remote, configured } = await pushRemote(name)
      const merge=(await git(['config','--get',`branch.${name}.merge`]).catch(()=>'' )).trim(),destination=remote===configured&&merge.startsWith('refs/heads/')?merge:branch
      await git(['check-ref-format',destination])
      const refspec = `${branch}:${destination}`
      const destinations = (await git(['remote','get-url','--push','--all',remote])).trimEnd().split('\n').length
      try {
        await git(['-c',`remote.${remote}.mirror=false`,'push','--porcelain','--no-force','--no-follow-tags','--no-recurse-submodules','--set-upstream','--',remote,refspec])
      } catch (error) {
        const reports = (error.stdout ?? '').split('\n').map(line => line.split('\t')).filter(([,ref]) => ref === refspec)
        if (reports.length === destinations && reports.every(([flag,,summary]) => flag === '!' && /^\[(?:remote )?rejected\](?:\s|$)/.test(summary))) throw error
        throw new UnconfirmedPush(`Git did not confirm the push of ${destination} to ${remote}. Inspect the remote branch before reconciling in Settings → Devices.\n${error.stderr?.trim() || error.message}`)
      }
      pushedHead = destination.replace(/^refs\/heads\//, '')
      return null
    }
    const a=input.action;let args
    if(a.kind==='stage'||a.kind==='unstage') {
      const files = [a.path, ...(a.previousPath == null || (!localGit && !a.previousPath) ? [] : [a.previousPath])]
      for (const file of files) {
        if (localGit) {
          if (typeof file !== 'string' || !file || isAbsolute(file) || file.split('/').some(part => part === '..' || part === '.git') || file.startsWith('./') || file === '.') throw Error('Choose a file inside the project')
        } else await safe(file, true)
      }
      const staged = a.kind === 'stage' ? ['add', '-A'] : (await git(['rev-parse', '--verify', 'HEAD']).then(() => true, () => false) ? ['restore', '--staged'] : ['rm', '--cached', '-f'])
      args = [...staged, '--', ...files]
    }
    else if (a.kind === 'commitChanges') {
      if (typeof a.message !== 'string' || !a.message.trim()) throw Error('Enter a commit message')
      const current = await git(['symbolic-ref','--quiet','--short','HEAD']).catch(() => git(['rev-parse','--short','HEAD']))
      if (current.trimEnd() !== a.expectedBranch) throw Error('The checkout branch changed. Reopen the action.')
      if (a.newBranch != null) {
        if (typeof a.newBranch !== 'string' || !a.newBranch || a.newBranch.startsWith('-')) throw Error('Enter a valid branch name')
        await git(['check-ref-format','refs/heads/' + a.newBranch])
        await git(['switch','--no-overwrite-ignore','--no-recurse-submodules','-c',a.newBranch])
      }
      try { await git(['commit','-m',a.message.trim()]) }
      catch (error) {
        if (!a.newBranch) throw error
        throw Object.assign(error, {stderr: 'Created ' + a.newBranch + '. Commit failed: ' + (error.stderr || error.message)})
      }
      if (a.push === true) {
        try { await pushBranch() } catch (error) {
          throw Object.assign(error, {stderr: 'Committed locally. ' + (error.stderr || error.message)})
        }
      }
      return null
    }
    else if(a.kind==='commit'){if(typeof a.message!=='string'||!a.message.trim())throw Error('Enter a commit message');args=['commit','-m',localGit?a.message.trim():a.message]}
    else if(a.kind==='fetch')args=localGit?['fetch','--all']:['fetch']
    else if(a.kind==='pull')args=localGit?['pull','--ff-only','--no-rebase','--no-autostash','--no-recurse-submodules']:['pull','--ff-only']
    else if(a.kind==='push') return pushBranch()
    else if (a.kind === 'createPr' || a.kind === 'prContext') {
      const branch = (await git(['symbolic-ref','--quiet','--short','HEAD']).catch(() => '')).trim()
      if (!branch) throw Error('Switch to a branch before creating a pull request.')
      const protectedNames = await protectedBranches(git)
      if (protectedNames.includes(branch)) throw Error(branch + ' is a default branch. Create a feature branch first.')
      const head = (await git(['rev-parse', '--verify', 'HEAD'])).trim()
      if (a.kind === 'prContext') {
        const { remote } = await pushRemote(branch)
        const prefix = 'refs/remotes/' + remote + '/'
        const candidates = ['HEAD', 'main', 'master']
        const configured = (await git(['config', '--get', 'branch.' + branch + '.gh-merge-base']).catch(() => '')).trim()
        if (configured) candidates.splice(0, candidates.length, configured)
        let base = ''
        for (const candidate of candidates) {
          base = (await git(['rev-parse', '--verify', '--quiet', prefix + candidate + '^{commit}']).catch(() => '')).trim()
          if (base) break
        }
        if (!base) throw Error('Fetch the default or configured base branch before creating a pull request.')
        const commits = await git(['log', '--max-count=30', '--format=%h %s%n%b', base + '..' + head])
        if (!commits.trim()) throw Error('This branch has no commits to open as a pull request.')
        const range = base + '...' + head
        const stat = await git(['diff', '--no-ext-diff', '--stat', range])
        const patch = await git(['diff', '--no-ext-diff', '--no-textconv', range]).catch(error => {
          if (error.code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw error
          return '[Patch exceeds the Git output limit.]'
        })
        return JSON.stringify({ branch, head, evidence: ['Branch: ' + branch, 'Commits:\n' + commits.slice(0, 8000), 'Diff stat:\n' + stat.slice(0, 6000), 'Patch (excerpt):\n' + patch.slice(0, 55000)].join('\n\n') })
      }
      if (a.expectedBranch !== branch || a.expectedHead !== head) throw Error('The branch or its commits changed while the pull request was being written. Try again.')
      if (typeof a.title !== 'string' || !a.title.trim() || a.title.length > 256 || /[\r\n\0]/.test(a.title) ||
          typeof a.body !== 'string' || !a.body.trim() || a.body.length > 20000 || a.body.includes('\0')) throw Error('A written pull request title and body are required.')
      try { await pushBranch() } catch (error) { throw Object.assign(error, {stderr: 'Pull request not created. ' + (error.stderr || error.message)}) }
      const args = ['pr','create','--head',pushedHead || branch,'--title',a.title,'--body',a.body]
      if (a.draft === true) args.push('--draft')
      const path = [process.env.PATH, '/opt/homebrew/bin', '/usr/local/bin'].filter(Boolean).join(':')
      try {
        const { stdout } = await execute('gh', args, { cwd: root, timeout: 60000, maxBuffer: 1024 * 1024, env: { ...process.env, PATH: path, GH_PROMPT_DISABLED: '1' } })
        const url = stdout.split('\n').reverse().find(line => line.startsWith('https://'))
        if (!url) throw Error('Pull request created, but GitHub returned no link.')
        return url
      } catch (error) {
        if (error.code === 'ENOENT') throw Error('The GitHub CLI (gh) is not available on this computer.')
        throw Object.assign(error, {stderr: 'Pushed ' + branch + ', but the pull request was not created. ' + (error.stderr || error.message).trim()})
      }
    }
    else if(['switchBranch','createBranch','renameBranch','deleteBranch'].includes(a.kind)){
      const name=a.name;if(typeof name!=='string'||name.startsWith('-'))throw Error('Enter a valid branch name')
      const ref=`refs/${a.kind==='switchBranch' && a.remote?'remotes':'heads'}/${name}`;await git(['check-ref-format',ref])
      if(a.kind==='switchBranch'){await git(['show-ref','--verify','--',ref]);args=['switch','--no-overwrite-ignore','--no-recurse-submodules',a.remote?'--track':'--no-guess',a.remote?ref:name]}
      else if(a.kind==='createBranch')args=['switch','--no-overwrite-ignore','--no-recurse-submodules','-c',name]
      else {
        const protectedNames = await protectedBranches(git, true)
        if (protectedNames.some(protectedName => protectedName.toLowerCase() === name.toLowerCase())) throw Error('Protected branches cannot be renamed or deleted')
        if (a.kind==='deleteBranch') args=['branch','-d','--',name]
        else {if(typeof a.newName!=='string'||a.newName.startsWith('-'))throw Error('Enter a valid branch name');await git(['check-ref-format',`refs/heads/${a.newName}`]);args=['branch','-m','--',name,a.newName]}
      }
    }
    else throw Error('Unsupported Git action')
    await git(args);return null
  }
  throw Error('Unsupported remote workspace operation')
}
try {console.log(JSON.stringify({result:await main()}))}catch(error){
  const gitAction = input.command === 'project_git_action'
  console.log(JSON.stringify({error:gitAction ? error.stderr?.trim() || error.message : error.message, uncertain:error instanceof UnconfirmedPush || undefined}))
  // A normal Git rejection is a finished action. An interrupted helper cannot attest to the outcome.
  if ((!gitAction && !['project_edit_file', 'project_save_file'].includes(input.command)) || error.killed || error.signal || error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') process.exitCode=1
}
