import { invoke, isTauri } from "@tauri-apps/api/core"
import type { WorkspaceAccess } from "@/shared/hosts"
import { validProjectScriptCommand } from "../../shared/hub.ts"

/** A runnable command a project declares in one of its manifests, such as `dev` in package.json. */
export type ProjectScript = { name: string; command: string; source: string }

export function scriptLabel(script: ProjectScript) {
  const subfolder = script.source.slice(0, Math.max(0, script.source.lastIndexOf("/")))
  return subfolder ? `${subfolder}/${script.name}` : script.name
}

type Listing = { truncated: boolean; entries: { name: string; directory: boolean }[] }
type Preview = { text: string | null; truncated: boolean }

/** Commands scripts usually mean to run often, listed first. */
const common = ["dev", "start", "serve", "run", "test", "lint", "check", "build", "format", "fmt"]

function jsonScripts(text: string, key: string) {
  try {
    const value = (JSON.parse(text) as Record<string, unknown>)[key]
    return value && typeof value === "object" ? Object.keys(value).filter(name => !name.startsWith("//")) : []
  } catch { return [] }
}

/** Keys of `section` in a simple TOML or YAML document, matched by `line`. */
function sectionKeys(text: string, section: RegExp, line: RegExp, end: RegExp) {
  const names: string[] = []
  let inside = false
  for (const row of text.split(/\r?\n/)) {
    if (section.test(row)) { inside = true; continue }
    if (inside && end.test(row)) break
    const match = inside && row.match(line)
    if (match) names.push(match[1])
  }
  return names
}

function nodeRunner(files: Set<string>) {
  if (files.has("bun.lock") || files.has("bun.lockb")) return "bun run"
  if (files.has("pnpm-lock.yaml")) return "pnpm run"
  if (files.has("yarn.lock")) return "yarn"
  return "npm run"
}

/** Manifests read for scripts: each returns the scripts it declares, given its text and the folder's file names. */
const manifests: { files: string[]; read?: true; scripts: (text: string, files: Set<string>) => [name: string, command: string][] }[] = [
  { files: ["package.json"], read: true, scripts: (text, files) => jsonScripts(text, "scripts").map(name => [name, `${nodeRunner(files)} ${shellWord(name)}`]) },
  { files: ["deno.json"], read: true, scripts: text => jsonScripts(text, "tasks").map(name => [name, `deno task ${shellWord(name)}`]) },
  { files: ["composer.json"], read: true, scripts: text => jsonScripts(text, "scripts").map(name => [name, `composer run-script ${shellWord(name)}`]) },
  { files: ["Makefile", "makefile", "GNUmakefile"], read: true, scripts: text => [...new Set(Array.from(text.matchAll(/^([A-Za-z0-9][\w.-]*)\s*:(?!=)/gm), match => match[1]))].map(name => [name, `make ${name}`]) },
  { files: ["justfile", "Justfile", ".justfile"], read: true, scripts: text => Array.from(text.matchAll(/^@?([A-Za-z_][\w-]*)[^:=\n]*:(?!=)/gm), match => [match[1], `just ${match[1]}`]) },
  { files: ["Taskfile.yml", "Taskfile.yaml"], read: true, scripts: text => sectionKeys(text, /^tasks:\s*$/, /^ {2}([\w:.-]+):/, /^\S/).map(name => [name, `task ${name}`]) },
  { files: ["pyproject.toml"], read: true, scripts: text => [
    ...sectionKeys(text, /^\[tool\.poe\.tasks\]/, /^([\w-]+)\s*=/, /^\[/).map((name): [string, string] => [name, `poe ${name}`]),
    ...sectionKeys(text, /^\[tool\.pdm\.scripts\]/, /^([\w-]+)\s*=/, /^\[/).map((name): [string, string] => [name, `pdm run ${name}`]),
  ] },
  { files: ["Procfile"], read: true, scripts: text => Array.from(text.matchAll(/^([\w-]+):\s*(.+)$/gm), match => [match[1], match[2].trim()]) },
  { files: ["Cargo.toml"], scripts: () => [["run", "cargo run"], ["test", "cargo test"], ["build", "cargo build"], ["check", "cargo check"]] },
  { files: ["go.mod"], scripts: () => [["run", "go run ."], ["test", "go test ./..."], ["build", "go build ./..."]] },
]

const lockfiles = ["bun.lock", "bun.lockb", "pnpm-lock.yaml", "yarn.lock"]
const discoveryNames = [...manifests.flatMap(manifest => manifest.files), ...lockfiles]

function shellWord(word: string) {
  return /^[\w./:-]+$/.test(word) ? word : "'" + word.replaceAll("'", "'\\''") + "'"
}

async function readScripts(access: WorkspaceAccess, directory: string, subfolder: string, files: Set<string>) {
  const found = await Promise.all(manifests.map(async manifest => {
    const filename = manifest.files.find(name => files.has(name))
    if (!filename) return []
    const source = subfolder ? subfolder + "/" + filename : filename
    const preview = manifest.read ? await access.invoke<Preview>("project_file", { directory, path: source }).catch(error => {
      throw new Error(`Couldn’t read ${source}: ${String(error).replace(/^Error:\s*/, "")}`)
    }) : { text: "", truncated: false }
    if (preview.text == null || preview.truncated) throw new Error(`Couldn’t read the full manifest ${source}.`)
    return manifest.scripts(preview.text, files).filter(([, command]) => validProjectScriptCommand(command)).map(([name, command]) => ({
      name, source, command: subfolder ? `(cd ${shellWord("./" + subfolder)} && ${command})` : command,
    }))
  }))
  const rank = (script: ProjectScript) => { const index = common.indexOf(script.name); return index < 0 ? common.length : index }
  return found.flat().sort((a, b) => rank(a) - rank(b))
}

/** Prefer scripts declared at the checkout root. A parent folder can also contain several app folders. */
export async function projectScripts(access: WorkspaceAccess, directory: string): Promise<ProjectScript[]> {
  const listing = await access.invoke<Listing>("project_files", { directory, path: "" })
  const scripts = await readScripts(access, directory, "", new Set(listing.entries.filter(entry => !entry.directory).map(entry => entry.name)))
  if (scripts.length && !listing.truncated) return scripts

  const { entries, limited } = await access.invoke<{ entries: { path: string }[]; limited: boolean }>("project_search", {
    directory, query: "", contents: false, names: discoveryNames,
  })
  const folders = new Map<string, Set<string>>()
  for (const { path } of entries) {
    const parts = path.split("/")
    if (parts.some(part => !part || part === "." || part === ".." || /[\x00-\x1f\x7f]/.test(part))) continue
    const filename = parts.pop()!
    const subfolder = parts.join("/")
    if (!subfolder && !listing.truncated) continue
    if (!folders.has(subfolder)) folders.set(subfolder, new Set())
    folders.get(subfolder)!.add(filename)
  }
  const rootFiles = folders.get("")
  const rootScripts = rootFiles ? await readScripts(access, directory, "", rootFiles) : scripts
  if (rootScripts.length) return rootScripts
  // Bound manifest reads when the selected folder contains many independent projects.
  const nested = (await Promise.all([...folders].filter(([folder]) => folder).slice(0, 24)
    .map(([folder, files]) => readScripts(access, directory, folder, files)))).flat()
  if (!nested.length && (limited || folders.size > 24)) throw new Error("Script search reached its limit. Add the app folder directly in Project Settings.")
  return nested
}

/** Ports a local folder's processes listen on, from the native `project_listeners` command. */
export function localPorts(directory: string) {
  return isTauri() ? invoke<{ port: number }[]>("project_listeners", { directories: [directory] }).then(list => list.map(item => item.port)) : Promise.resolve([])
}

/** Watches for a port that was absent before the command started. */
export function watchNewPort(ports: () => Promise<number[]>, baseline: number[], found: (port: number) => void, timeoutMs = 120_000) {
  let stopped = false
  const before = new Set(baseline)
  const started = Date.now()
  const check = async () => {
    if (stopped || Date.now() - started >= timeoutMs) return
    const current = await ports().catch(() => [])
    if (stopped) return
    const fresh = current.find(port => !before.has(port))
    if (fresh !== undefined) { stopped = true; found(fresh); return }
    setTimeout(check, 4000)
  }
  void check()
  return () => { stopped = true }
}
