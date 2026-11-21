import * as modules from 'node:module'
import { readFileSync } from 'node:fs'

// Compile on the hub; the device only receives JavaScript and uses its own Node.
export function remoteFiles(paths: string[]) {
  return Object.fromEntries(paths.map(path => {
    let source = readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
    if (path.endsWith('.ts')) source = modules.stripTypeScriptTypes(source)
    if (/\.(ts|mjs|js)$/.test(path)) source = source.replace(/(["'`])((?:\.{1,2}\/|hub\/|src\/)[^"'`\n]+)\.ts\1/g, '$1$2.js$1')
    return [path.replace(/\.ts$/, '.js'), source]
  }))
}
