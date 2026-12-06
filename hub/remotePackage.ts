import * as modules from 'node:module'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Compile on the hub; the device only receives JavaScript and uses its own Node.
export function remoteFiles(paths: string[]) {
  return Object.fromEntries(paths.map(path => {
    let source = readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
    if (path.endsWith('.ts')) source = modules.stripTypeScriptTypes(source)
    if (/\.(ts|mjs|js)$/.test(path)) source = source.replace(/(["'`])((?:\.{1,2}\/|hub\/|src\/)[^"'`\n]+)\.ts\1/g, '$1$2.js$1')
    return [path.replace(/\.ts$/, '.js'), source]
  }))
}

export function hubServiceFiles() {
  const paths = ['hub', 'src/shared'].flatMap(folder => readdirSync(new URL(`../${folder}/`, import.meta.url)).sort()
    .filter(name => /\.(ts|js|mjs|py)$/.test(name)).map(name => `${folder}/${name}`))
  const files = { 'package.json': '{"type":"module"}', ...remoteFiles(paths) } as Record<string, string>
  const markdown = new URL('../', import.meta.resolve('@tanstack/markdown'))
  const markdownFiles = readdirSync(new URL('dist/', markdown), { recursive: true, encoding: 'utf8' }).filter(path => path.endsWith('.js'))
  for (const path of ['package.json', 'README.md', ...markdownFiles.map(path => `dist/${path}`)]) {
    files[`node_modules/@tanstack/markdown/${path}`] = readFileSync(new URL(path, markdown), 'utf8')
  }
  const diff = new URL('.', import.meta.resolve('diff/package.json'))
  const esm = readdirSync(new URL('libesm/', diff), { recursive: true, encoding: 'utf8' })
    .filter(name => name.endsWith('.js')).sort()
  for (const path of ['package.json', 'LICENSE', ...esm.map(name => `libesm/${name}`)]) {
    files[`node_modules/diff/${path}`] = readFileSync(new URL(path, diff), 'utf8')
  }
  // Browser authorization uses the SDK’s JavaScript entry and Zod. Native agent execution stays with the CLI.
  const sdk = new URL('../../', import.meta.resolve('@cursor/sdk'))
  const zod = new URL('.', import.meta.resolve('zod/package.json'))
  for (const path of ['package.json', 'LICENSE.md', ...readdirSync(new URL('dist/esm/', sdk)).filter(name => name.endsWith('.js') || name.endsWith('.js.LICENSE.txt')).sort().map(name => `dist/esm/${name}`)]) {
    files[`node_modules/@cursor/sdk/${path}`] = readFileSync(new URL(path, sdk), 'utf8')
  }
  const zodFiles = readdirSync(zod, { recursive: true, encoding: 'utf8' }).filter(path =>
    !path.startsWith('src/') && (path.endsWith('.js') || path === 'LICENSE' || path.endsWith('package.json'))).sort()
  for (const path of zodFiles) files[`node_modules/zod/${path}`] = readFileSync(new URL(path, zod), 'utf8')
  Object.assign(files, runtimePackageFiles())
  return files
}

// Packages the device LAN listener (selfsigned) and LAN client (undici) load, with their runtime dependencies. Both the SSH install and the macOS service get them from here.
const RUNTIME_PACKAGES = ['selfsigned', 'undici']
function findPackage(name: string, from: string) {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, 'node_modules', name)
    if (existsSync(join(candidate, 'package.json'))) return candidate
    if (dirname(dir) === dir) throw new Error(`Runtime package ${name} is not installed`)
  }
}
function addPackageFiles(files: Record<string, string>, name: string, from: string, seen = new Set<string>()) {
  const dir = findPackage(name, from)
  if (seen.has(dir)) return
  seen.add(dir)
  for (const path of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
    const parts = path.split('/')
    if (!/\.(?:c|m)?js$|\.json$|(?:^|\/)(?:LICENSE|README\.md)$/i.test(path) || parts.some(part => ['node_modules', 'docs', 'scripts', 'test', 'tests', 'examples'].includes(part))) continue
    const full = join(dir, path)
    if (statSync(full).isFile()) files[`node_modules/${name}/${path}`] = readFileSync(full, 'utf8')
  }
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { dependencies?: Record<string, string> }
  for (const dependency of Object.keys(manifest.dependencies ?? {})) addPackageFiles(files, dependency, dir, seen)
}
function runtimePackageFiles() {
  const files: Record<string, string> = {}
  const root = fileURLToPath(new URL('../', import.meta.url))
  for (const name of RUNTIME_PACKAGES) addPackageFiles(files, name, root)
  return files
}
