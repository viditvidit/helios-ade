import { globSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { isAbsolute, join } from "node:path"

/** Host aliases named in the user's SSH configuration. Reads files only: OpenSSH resolves an alias when it connects. */
export function sshAliases(file = join(homedir(), ".ssh/config"), depth = 0): string[] {
  if (depth > 16) return []
  let text: string
  try { text = readFileSync(file, "utf8") } catch { return [] }
  const found = text.split(/\r?\n/).flatMap(line => {
    const [, keyword = "", value = ""] = /^\s*(\w+)(?:\s*=\s*|\s+)(.*)$/.exec(line) ?? []
    const words = (value.match(/"[^"]*"|\S+/g) ?? []).map(word => word.replaceAll('"', ""))
    const comment = words.findIndex(word => word.startsWith("#"))
    const names = comment < 0 ? words : words.slice(0, comment)
    if (keyword.toLowerCase() === "host") return names.filter(name => !/[*?!]/.test(name))
    if (keyword.toLowerCase() !== "include") return []
    return names.flatMap(name => {
      const path = name.replace(/^~(?=\/)/, homedir())
      let files: string[]
      try { files = globSync(isAbsolute(path) ? path : join(homedir(), ".ssh", path)) } catch { return [] }
      return files.sort().flatMap(path => sshAliases(path, depth + 1))
    })
  })
  return [...new Set(found)]
}
