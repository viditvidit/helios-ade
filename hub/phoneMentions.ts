import { execFile } from "node:child_process"
import { basename } from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"
import { projectVisible, type ProjectFolder } from "../src/shared/hub.ts"
import type { PhoneMentionItem, PhoneMentionResult } from "../src/shared/phone.ts"
import { projectReferenceToken, projectRelativePath } from "../src/shared/projectReference.ts"
import type { AppConnections } from "./appConnections.ts"
import type { Devices } from "./devices.ts"
import type { Hosts } from "./hosts.ts"
import { hubName } from "./phoneInbox.ts"
import type { PluginSkills } from "./pluginSkills.ts"
import type { Runtime } from "./runtime.ts"
import type { ScratchpadsStore } from "./scratchpads.ts"
import type { Store } from "./store.ts"

const execute = promisify(execFile)
const script = fileURLToPath(new URL("./remoteWorkspace.mjs", import.meta.url))
const visible = (path: string) => path.split("/").every(part =>
  !part.startsWith(".") && !["node_modules", "target", "dist"].includes(part))
const parentFolder = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")))
const labelFor = (path: string, directory: string) => path.split("/").at(-1) || basename(directory)

type Listing = { entries: { name: string; directory: boolean; ignored?: boolean }[] }
type Search = { entries: { path: string; directory?: boolean }[] }
type Changes = { entries?: { path: string; index: string; worktree: string; deleted?: boolean }[] }
type FileEntry = { path: string; directory: boolean; root: ProjectFolder; change?: string }

export type MentionDeps = {
  store: Store
  runtime: Runtime
  hosts?: Hosts
  devices?: Devices
  apps?: AppConnections
  scratchpads?: ScratchpadsStore
  skills?: PluginSkills
}

export type MentionQuery = {
  projectId: string
  chatId?: string
  query: string
  kind?: string
  hostId?: string
  directory?: string
  folder?: string
}

export async function runWorkspace<T>(deps: MentionDeps, root: ProjectFolder, request: Record<string, unknown>): Promise<T> {
  const payload = { ...request, directory: root.directory }
  if (root.hostId !== "local") {
    if (!deps.hosts) throw new Error("Remote host unavailable")
    return deps.hosts.at(root, payload as { directory: string; command: string; [key: string]: unknown }) as Promise<T>
  }
  const env = { ...process.env }
  delete env.HELIOS_HUB_TOKEN
  const { stdout } = await execute(process.execPath, [script, Buffer.from(JSON.stringify(payload)).toString("base64")], {
    env, timeout: 10_000, maxBuffer: 4 * 1024 * 1024,
  })
  const parsed = JSON.parse(stdout) as { result?: T; error?: string }
  if (parsed.error) throw new Error(parsed.error)
  return parsed.result as T
}

function hostName(deps: MentionDeps, hostId: string) {
  return hostId === "local" ? hubName : deps.hosts?.hosts().find(host => host.id === hostId)?.name ?? hostId
}

function hostAvailable(deps: MentionDeps, hostId: string) {
  return hostId === "local" || deps.devices?.connection(hostId).status === "connected"
}

function scratchpadAge(timestamp: number) {
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000))
  return minutes < 1 ? "Now" : minutes < 60 ? `${minutes}m` : minutes < 1440 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 1440)}d`
}

export async function searchPhoneMentions(deps: MentionDeps, input: MentionQuery): Promise<PhoneMentionResult> {
  const projectId = deps.store.registeredProjectId(input.projectId)
  if (!projectId) throw new Error("Project unavailable")
  const project = deps.store.snapshot(false, false).projects.find(item => item.id === projectId && projectVisible(item))
  if (!project) throw new Error("Project unavailable")

  const kind = input.kind && ["file", "folder", "app", "scratchpad", "slash"].includes(input.kind) ? input.kind : undefined
  const query = input.query.slice(0, 200)
  const needle = query.toLowerCase()
  const browsingFolder = Boolean(input.hostId && input.directory)
  const folderPath = input.folder ?? ""
  if (browsingFolder && !projectRelativePath(folderPath)) throw new Error("Invalid folder path")

  if (kind === "slash") {
    const slashItems: PhoneMentionItem[] = []
    const lastRun = input.chatId ? deps.runtime.recordedRuns(input.chatId).findLast(run => !run.assignmentId) : undefined
    const nativeCommands = lastRun?.turn.commands ?? []
    for (const cmd of nativeCommands) {
      if (needle && !cmd.name.toLowerCase().includes(needle) && !cmd.description.toLowerCase().includes(needle)) continue
      slashItems.push({
        kind: "command",
        group: "Agent",
        label: `/${cmd.name}`,
        hint: cmd.hint,
        detail: cmd.description,
        token: `/$${cmd.name}`,
      })
    }
    const heliosBuiltins = [
      { name: "delegate", detail: "Hand a task to another model", hint: "@model" },
      { name: "consult", detail: "Ask up to 4 models for read-only advice", hint: "@model" },
      { name: "review", detail: "Have another model review uncommitted changes", hint: "@model" },
    ]
    for (const cmd of heliosBuiltins) {
      if (needle && !cmd.name.includes(needle)) continue
      slashItems.push({
        kind: "command",
        group: "Helios",
        label: `/${cmd.name}`,
        hint: cmd.hint,
        detail: cmd.detail,
        token: `/${cmd.name}`,
      })
    }
    if (deps.skills) {
      for (const skill of deps.skills.skills(projectId)) {
        const short = skill.name.slice(skill.name.lastIndexOf(":") + 1)
        if (needle && !skill.name.toLowerCase().includes(needle) && !short.toLowerCase().includes(needle)) continue
        slashItems.push({
          kind: "skill",
          group: "Skills",
          label: `/${short}`,
          hint: skill.name.includes(":") ? skill.name.slice(0, skill.name.lastIndexOf(":")) : undefined,
          detail: skill.description,
          token: `$${skill.name}`,
        })
      }
    }
    return { items: slashItems.slice(0, 40) }
  }

  const items: PhoneMentionItem[] = []
  let partial = false

  // Apps and scratchpads (only when not drilled into a folder)
  if (!browsingFolder && (!kind || kind === "app") && deps.apps) {
    const apps = deps.apps.mentionable(projectId)
      .filter(app => !needle || app.name.toLowerCase().includes(needle) || app.slug.includes(needle))
      .slice(0, kind === "app" ? 12 : 5)
    for (const app of apps) {
      const extra = app.accounts.length > 1 ? ` +${app.accounts.length - 1}` : ""
      items.push({
        kind: "app", label: app.name,
        detail: `App · ${app.defaultAccount ?? app.accounts[0]}${extra}`,
        token: `@app:${app.slug}`,
      })
    }
  }

  if (!browsingFolder && (!kind || kind === "scratchpad") && deps.scratchpads) {
    const pads = deps.scratchpads.mentionable(projectId)
      .filter(pad => !needle || pad.title.toLowerCase().includes(needle))
      .sort((a, b) => Number(b.title.toLowerCase().startsWith(needle)) - Number(a.title.toLowerCase().startsWith(needle)) ||
        b.updatedAt - a.updatedAt || a.title.localeCompare(b.title))
      .slice(0, kind === "scratchpad" ? 12 : 4)
    for (const pad of pads) {
      items.push({
        kind: "scratchpad", label: pad.title,
        detail: `Scratchpad · ${scratchpadAge(pad.updatedAt)}`,
        token: `@scratchpad:{${pad.id}}`,
      })
    }
  }

  if (kind === "app" || kind === "scratchpad") return { items }

  // Project roots (including active chat worktree when present)
  const roots = [...deps.store.projectRoots(projectId)]
  const tree = input.chatId ? deps.runtime.chatWorktree(input.chatId) : undefined
  if (tree?.state === "ready" && !roots.some(root => root.hostId === tree.computerId && root.directory === tree.directory)) {
    roots.unshift({ hostId: tree.computerId, directory: tree.directory })
  }
  const targets = browsingFolder
    ? roots.filter(root => root.hostId === input.hostId && root.directory === input.directory)
    : roots
  if (browsingFolder && !targets.length) throw new Error("Folder unavailable")

  const fileMatches = new Map<string, FileEntry>()
  const add = (entry: FileEntry) => {
    const key = `${entry.root.hostId}\0${entry.root.directory}\0${entry.path}`
    const existing = fileMatches.get(key)
    if (!existing || (!existing.change && entry.change)) fileMatches.set(key, entry)
  }

  const listDir = browsingFolder ? folderPath : parentFolder(query)
  const results = await Promise.all(targets.map(async root => {
    if (!hostAvailable(deps, root.hostId)) { partial = true; return }
    if (!browsingFolder && basename(root.directory).toLowerCase().includes(needle)) {
      add({ path: "", directory: true, root })
    }
    const listing = runWorkspace<Listing>(deps, root, { command: "project_files", path: listDir, visible: true })
    const search = !browsingFolder && query
      ? runWorkspace<Search>(deps, root, { command: "project_search", query, contents: false, directories: true })
      : Promise.resolve<Search>({ entries: [] })
    const changes = !browsingFolder
      ? runWorkspace<Changes>(deps, root, { command: "project_changes" }).catch(() => undefined)
      : Promise.resolve(undefined)

    const [listResult, searchResult, changeResult] = await Promise.allSettled([listing, search, changes])
    if (listResult.status === "rejected" && (browsingFolder || !query || searchResult.status === "rejected")) {
      partial = true
      return
    }
    if (listResult.status === "fulfilled") {
      for (const entry of listResult.value.entries) {
        if (entry.ignored) continue
        const path = listDir ? `${listDir}/${entry.name}` : entry.name
        if ((browsingFolder || path.toLowerCase().includes(needle)) && visible(path)) {
          add({ path, directory: entry.directory, root })
        }
      }
    }
    if (searchResult.status === "fulfilled") {
      for (const entry of searchResult.value.entries) {
        const segments = entry.path.split("/")
        for (let depth = 1; depth < segments.length; depth++) {
          const dir = segments.slice(0, depth).join("/")
          if (dir.toLowerCase().includes(needle) && visible(dir)) add({ path: dir, directory: true, root })
        }
        if (entry.path.toLowerCase().includes(needle) && visible(entry.path)) {
          add({ path: entry.path, directory: entry.directory === true, root })
        }
      }
    }
    if (changeResult.status === "fulfilled" && changeResult.value?.entries) {
      for (const entry of changeResult.value.entries) {
        if (entry.deleted || !visible(entry.path) || !entry.path.toLowerCase().includes(needle)) continue
        const staged = ![" ", "?"].includes(entry.index)
        const unstaged = entry.worktree !== " "
        const change = entry.index === "?" ? "Untracked" : staged ? (unstaged ? "Staged and unstaged" : "Staged") : "Unstaged"
        add({ path: entry.path, directory: false, root, change })
      }
    }
  }))
  void results

  const sorted = [...fileMatches.values()]
    .filter(entry => browsingFolder || (kind !== "folder" || entry.directory) && (kind !== "file" || !entry.directory))
    .sort((a, b) => Number(Boolean(b.change)) - Number(Boolean(a.change)) ||
      Number(b.directory) - Number(a.directory) ||
      Number(labelFor(b.path, b.root.directory).toLowerCase() === needle) - Number(labelFor(a.path, a.root.directory).toLowerCase() === needle) ||
      Number(labelFor(b.path, b.root.directory).toLowerCase().startsWith(needle)) - Number(labelFor(a.path, a.root.directory).toLowerCase().startsWith(needle)) ||
      Number(Boolean(a.path)) - Number(Boolean(b.path)) ||
      labelFor(a.path, a.root.directory).localeCompare(labelFor(b.path, b.root.directory)) ||
      a.path.localeCompare(b.path))

  const chosen = browsingFolder
    ? sorted.slice(0, 40)
    : [...sorted.filter(entry => entry.change).slice(0, 10),
       ...sorted.filter(entry => !entry.change && entry.directory).slice(0, 10),
       ...sorted.filter(entry => !entry.change && !entry.directory).slice(0, 12)]

  const toItem = (entry: FileEntry): PhoneMentionItem => {
    const computer = hostName(deps, entry.root.hostId)
    const rootName = basename(entry.root.directory)
    const detail = entry.path ? `${rootName} · ${computer}` : computer
    return {
      kind: entry.directory ? "folder" : "file",
      label: labelFor(entry.path, entry.root.directory),
      detail,
      path: entry.path,
      change: entry.change,
      folder: entry.directory ? { hostId: entry.root.hostId, directory: entry.root.directory, path: entry.path } : undefined,
      token: projectReferenceToken(entry.directory ? "folder" : "file", { hostId: entry.root.hostId, directory: entry.root.directory, path: entry.path }),
    }
  }

  const changedItems = chosen.filter(entry => entry.change).map(toItem)
  const otherItems = chosen.filter(entry => !entry.change).map(toItem)
  return { items: [...changedItems, ...items, ...otherItems], ...(partial ? { partial: true } : {}) }
}
