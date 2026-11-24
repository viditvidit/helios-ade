import * as modules from 'node:module'
import { readdirSync, readFileSync } from 'node:fs'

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
  const diff = new URL('.', import.meta.resolve('diff/package.json'))
  const esm = readdirSync(new URL('libesm/', diff), { recursive: true, encoding: 'utf8' })
    .filter(name => name.endsWith('.js')).sort()
  for (const path of ['package.json', 'LICENSE', ...esm.map(name => `libesm/${name}`)]) {
    files[`node_modules/diff/${path}`] = readFileSync(new URL(path, diff), 'utf8')
  }
  return files
}
