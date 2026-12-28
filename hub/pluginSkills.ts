// Skill packs from Git marketplaces in the Claude Code plugin layout. Helios reads them as text and never runs their files.
import { execFile } from "node:child_process"
import { randomUUID } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync } from "node:fs"
import { basename, join, relative, sep } from "node:path"
import { promisify } from "node:util"
import { record } from "./acp.ts"
import type { Store } from "./store.ts"
import type { PluginSourceView, PluginView, SkillView } from "../src/shared/apps.ts"

type Source = { id: string; url: string; name: string; createdAt: number; fetchedAt?: number; error?: string; plugins: PluginView[] }

const run = promisify(execFile)
const FILE_LIMIT = 256 * 1024
const skillName = /^[a-z0-9][a-z0-9_-]{0,63}$/i

/** Resolves a path inside root, refusing escapes through `..` or symbolic links. */
function inside(root: string, path: string) {
  const target = join(root, path)
  if (!existsSync(target)) return undefined
  const real = realpathSync(target)
  return real === root || real.startsWith(root + sep) ? real : undefined
}

function frontmatter(text: string) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)
  const fields: Record<string, string> = {}
  for (const line of match?.[1].split(/\r?\n/) ?? []) {
    const field = /^(name|description):\s*(.*)$/.exec(line)
    if (field) fields[field[1]] = field[2].trim().replace(/^(["'])(.*)\1$/, "$2")
  }
  return fields
}

/** Folders holding a SKILL.md at or below `directory`, to a depth that covers `skills/<group>/<skill>`. */
function skillFolders(root: string, directory: string, depth = 3): string[] {
  if (inside(root, join(relative(root, directory), "SKILL.md"))) return [directory]
  if (depth === 0) return []
  return readdirSync(directory, { withFileTypes: true }).filter(entry => entry.isDirectory() && !entry.name.startsWith(".") && entry.name !== "node_modules")
    .flatMap(entry => { const child = inside(root, relative(root, join(directory, entry.name))); return child ? skillFolders(root, child, depth - 1) : [] })
}

/** Skill paths from a marketplace entry, else the plugin's own plugin.json, else every folder with a SKILL.md under skills/. */
function readSkills(root: string, pluginRoot: string, paths?: unknown[]): SkillView[] {
  const manifest = inside(root, join(relative(root, pluginRoot), ".claude-plugin/plugin.json"))
  const listed = paths ?? (manifest && Array.isArray(record(JSON.parse(readFileSync(manifest, "utf8"))).skills) ? record(JSON.parse(readFileSync(manifest, "utf8"))).skills as unknown[] : undefined)
  const base = relative(root, pluginRoot)
  const directories = (listed
    ? listed.filter((path): path is string => typeof path === "string").map(path => inside(root, join(base, path)))
    : [inside(root, join(base, "skills"))]).flatMap(directory => directory && statSync(directory).isDirectory() ? skillFolders(root, directory) : [])
  return [...new Set(directories)].flatMap(directory => {
    const file = inside(root, relative(root, join(directory, "SKILL.md")))
    if (!file || statSync(file).size > FILE_LIMIT) return []
    const fields = frontmatter(readFileSync(file, "utf8"))
    const name = fields.name || basename(directory)
    if (!skillName.test(name)) return []
    return [{ name, description: (fields.description ?? "").slice(0, 1_024), path: relative(root, directory) }]
  })
}

/** Lists plugins from `.claude-plugin/marketplace.json`, or treats the repository as one plugin. */
export function readPlugins(root: string, fallbackName: string): PluginView[] {
  const marketplace = inside(root, ".claude-plugin/marketplace.json")
  if (marketplace) {
    const plugins = record(JSON.parse(readFileSync(marketplace, "utf8"))).plugins
    const entries = Array.isArray(plugins) ? plugins : []
    return entries.map(record).filter(entry => typeof entry.name === "string").map(entry => {
      const base = { name: String(entry.name), description: String(entry.description ?? "").slice(0, 1_024) }
      const source = entry.source ?? "./"
      const pluginRoot = typeof source === "string" ? inside(root, source) : undefined
      if (!pluginRoot) return { ...base, skills: [], unavailableReason: "Only plugins stored in this repository are supported." }
      return { ...base, skills: readSkills(root, pluginRoot, Array.isArray(entry.skills) ? entry.skills : undefined) }
    })
  }
  const manifest = inside(root, ".claude-plugin/plugin.json")
  const details = manifest ? record(JSON.parse(readFileSync(manifest, "utf8"))) : {}
  return [{ name: typeof details.name === "string" ? details.name : fallbackName, description: String(details.description ?? "").slice(0, 1_024), skills: readSkills(root, root) }]
}

export function sourceUrl(value: unknown) {
  if (typeof value !== "string") throw new Error("Enter a Git repository URL.")
  const text = value.trim()
  const url = /^[\w.-]+\/[\w.-]+$/.test(text) ? `https://github.com/${text}.git` : text
  let parsed: URL
  try { parsed = new URL(url) } catch { throw new Error("Enter an https Git repository URL, or owner/repo for GitHub.") }
  // Credentials in a URL would be saved in plain text and shown in Settings.
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) throw new Error("Enter a public https Git repository URL without credentials.")
  return parsed.toString()
}

export class PluginSkills {
  private store: Store
  private directory: string
  private busy = new Set<string>()
  constructor(store: Store, dataDirectory: string) {
    this.store = store
    this.directory = join(dataDirectory, "plugins")
    mkdirSync(this.directory, { recursive: true, mode: 0o700 })
    store.db.exec(`CREATE TABLE IF NOT EXISTS plugin_sources (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS project_plugins (project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        plugin_key TEXT NOT NULL, PRIMARY KEY (project_id, plugin_key));`)
  }

  private all() {
    return this.store.db.prepare("SELECT data FROM plugin_sources").all().map(row => JSON.parse(String(row.data)) as Source).sort((a, b) => a.createdAt - b.createdAt)
  }
  private save(source: Source) {
    this.store.db.prepare("INSERT INTO plugin_sources VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data=excluded.data").run(source.id, JSON.stringify(source))
  }
  private root(id: string) { return join(this.directory, id) }

  sources(): PluginSourceView[] {
    return this.all().map(({ id, url, name, fetchedAt, error, plugins }) => ({ id, url, name, ...(fetchedAt && { fetchedAt }), ...(error && { error }),
      updating: this.busy.has(id), plugins: plugins.map(plugin => ({ ...plugin, key: `${id}:${plugin.name}` })) }))
  }

  async add(url: unknown, projectId?: string) {
    const address = sourceUrl(url)
    if (this.all().some(source => source.url === address)) throw new Error("This plugin source is already added.")
    const source: Source = { id: randomUUID(), url: address, name: basename(new URL(address).pathname).replace(/\.git$/, "") || address, createdAt: Date.now(), plugins: [] }
    this.save(source)
    const sources = await this.refresh(source.id)
    const added = sources.find(item => item.id === source.id)
    if (projectId && added && !added.error) {
      const keys = added.plugins.filter(plugin => plugin.skills.length && !plugin.unavailableReason).map(plugin => plugin.key)
      this.setProjectPlugins(projectId, keys, "enable")
    }
    return sources
  }

  /** Clones into a fresh folder and swaps it in, so a failed update keeps the previous copy. */
  async refresh(id: unknown) {
    const source = this.all().find(item => item.id === id)
    if (!source) throw new Error("This plugin source no longer exists.")
    if (this.busy.has(source.id)) throw new Error("This source is already updating.")
    this.busy.add(source.id)
    const next = join(this.directory, `.${source.id}-${randomUUID()}`)
    try {
      await run("git", ["clone", "--depth", "1", "--no-tags", "--single-branch", "--", source.url, next], {
        timeout: 120_000, maxBuffer: 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "" } })
      const plugins = readPlugins(realpathSync(next), source.name)
      const empty = plugins.every(plugin => !plugin.skills.length) && !plugins.some(plugin => plugin.unavailableReason)
      rmSync(this.root(source.id), { recursive: true, force: true })
      renameSync(next, this.root(source.id))
      this.save({ ...source, plugins, fetchedAt: Date.now(),
        error: empty ? "No skills were found. Helios reads SKILL.md folders under skills/ and the skills paths in .claude-plugin/plugin.json." : undefined })
    } catch (error) {
      rmSync(next, { recursive: true, force: true })
      const message = error instanceof SyntaxError ? "The marketplace file is not valid JSON."
        : "Could not download this repository. Check the URL and that it is public."
      this.save({ ...source, error: message })
    } finally { this.busy.delete(source.id) }
    return this.sources()
  }

  remove(id: unknown) {
    const source = this.all().find(item => item.id === id)
    if (!source) throw new Error("This plugin source no longer exists.")
    this.store.db.prepare("DELETE FROM project_plugins WHERE plugin_key LIKE ? ESCAPE '\\'").run(`${source.id.replace(/[%_\\]/g, "\\$&")}:%`)
    this.store.db.prepare("DELETE FROM plugin_sources WHERE id=?").run(source.id)
    rmSync(this.root(source.id), { recursive: true, force: true })
    return this.sources()
  }

  projectPlugins(projectId: string) {
    return this.store.db.prepare("SELECT plugin_key FROM project_plugins WHERE project_id=?").all(projectId).map(row => String(row.plugin_key))
  }
  setProjectPlugins(projectId: string, keys: unknown, action: "replace" | "enable" | "disable" = "replace") {
    if (!Array.isArray(keys) || !keys.every(key => typeof key === "string")) throw new Error("Choose plugins.")
    const known = new Set(this.sources().flatMap(source => source.plugins.map(plugin => plugin.key)))
    const chosen = [...new Set(keys as string[])]
    if (chosen.some(key => !known.has(key))) throw new Error("A selected plugin is no longer available.")
    this.store.transaction(() => {
      if (action === "replace") this.store.db.prepare("DELETE FROM project_plugins WHERE project_id=?").run(projectId)
      const change = this.store.db.prepare(action === "disable" ? "DELETE FROM project_plugins WHERE project_id=? AND plugin_key=?"
        : "INSERT OR IGNORE INTO project_plugins (project_id, plugin_key) VALUES (?, ?)")
      for (const key of chosen) change.run(projectId, key)
    })
    return this.projectPlugins(projectId)
  }

  /** Skills enabled for a project. The first enabled plugin wins a duplicate name. */
  skills(projectId: string) {
    const enabled = new Set(this.projectPlugins(projectId))
    const result = new Map<string, SkillView & { sourceId: string; plugin: string }>()
    for (const source of this.all()) for (const plugin of source.plugins) {
      if (!enabled.has(`${source.id}:${plugin.name}`)) continue
      for (const skill of plugin.skills) if (!result.has(skill.name)) result.set(skill.name, { ...skill, sourceId: source.id, plugin: plugin.name })
    }
    return [...result.values()]
  }

  /** Text for the run context: available skills on a new session, and any skill the prompt names. */
  context(projectId: string, prompt: string, freshSession: boolean) {
    const skills = this.skills(projectId)
    if (!skills.length) return ""
    const named = skills.filter(skill => new RegExp(`(?:^|\\s)[/$]${skill.name.replace(/[-]/g, "\\-")}(?=\\s|$)`, "i").test(prompt))
    const lines: string[] = []
    if (freshSession) lines.push(`Helios plugin skills for this project (read one with helios_skill_read before following it):\n${skills.slice(0, 40)
      .map(skill => `- ${skill.name}: ${skill.description.slice(0, 200)}`).join("\n")}${skills.length > 40 ? "\nCall helios_skill_read without a name to list the rest." : ""}`)
    if (named.length) lines.push(`The user invoked ${named.map(skill => skill.name).join(", ")}. Read ${named.length === 1 ? "it" : "each"} with helios_skill_read and follow it for this request.`)
    return lines.join("\n")
  }

  read(projectId: string, input: Record<string, unknown>) {
    const skills = this.skills(projectId)
    if (input.name === undefined) return { skills: skills.map(({ name, description, plugin }) => ({ name, description, plugin })) }
    const skill = skills.find(item => item.name === input.name)
    if (!skill) throw new Error("This skill is not enabled for this project. Call helios_skill_read without a name to list skills.")
    const root = realpathSync(this.root(skill.sourceId))
    const directory = inside(root, skill.path)
    const path = typeof input.path === "string" && input.path ? input.path : "SKILL.md"
    const file = directory && !path.startsWith("/") ? inside(directory, path) : undefined
    if (!directory || !file || !statSync(file).isFile()) throw new Error("This skill file is unavailable.")
    if (statSync(file).size > FILE_LIMIT) throw new Error("This skill file is too large to read.")
    const files = readdirSync(directory, { recursive: true, encoding: "utf8" }).filter(name => !name.split(sep).some(part => part.startsWith("."))).slice(0, 200)
    return { name: skill.name, plugin: skill.plugin, path, content: readFileSync(file, "utf8"),
      ...(path === "SKILL.md" && { files, note: "Read other listed files with path. Helios supplies skill files as text; run nothing from them unless the user asks." }) }
  }
}
