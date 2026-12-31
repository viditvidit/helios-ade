import * as modules from 'node:module'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, posix } from 'node:path'

// Compile on the hub; the device only receives JavaScript and uses its own Node.
export function remoteFiles(paths: string[]) {
  return Object.fromEntries(paths.map(path => {
    let source = readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
    if (path.endsWith('.ts')) source = modules.stripTypeScriptTypes(source)
    if (/\.(ts|mjs|js)$/.test(path)) source = source.replace(/(["'`])((?:\.{1,2}\/|hub\/|src\/)[^"'`\n]+)\.ts\1/g, '$1$2.js$1')
    return [path.replace(/\.ts$/, '.js'), source]
  }))
}

function reachableShared(seeds: string[]) {
  const seen = new Set(seeds)
  const queue = [...seeds]
  const shared = new Set<string>()
  const pattern = /(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"'\n]+?\.(?:ts|js|mjs))["']/g
  while (queue.length) {
    const file = queue.shift()!
    if (!/\.(ts|js|mjs)$/.test(file)) continue
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
    for (const match of source.matchAll(pattern)) {
      let target = posix.normalize(posix.join(dirname(file), match[1]))
      if (target.endsWith('.js') && !existsSync(new URL(`../${target}`, import.meta.url))) {
        const ts = target.slice(0, -3) + '.ts'
        if (existsSync(new URL(`../${ts}`, import.meta.url))) target = ts
      }
      if (seen.has(target) || !existsSync(new URL(`../${target}`, import.meta.url))) continue
      seen.add(target)
      if (target.startsWith('src/shared/') && /\.(ts|js|mjs)$/.test(target)) shared.add(target)
      queue.push(target)
    }
  }
  return [...shared].sort()
}

export function hubServiceFiles() {
  const hubPaths = readdirSync(new URL('../hub/', import.meta.url)).sort()
    .filter(name => (/\.(ts|js|mjs|py)$/.test(name) && !/\.test\./.test(name)) || name === 'simulatorVersions.json').map(name => `hub/${name}`)
  const paths = [...hubPaths, ...reachableShared(hubPaths)]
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
  return files
}
