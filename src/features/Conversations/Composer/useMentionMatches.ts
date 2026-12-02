import { useContext, useEffect, useEffectEvent, useState } from "react"
import { useWorkspaceAccess } from "@/features/Hub"
import { projectName, type FileRoot } from "@/features/Sessions"
import { fileRootKey, ProjectRoots, sameFileRoot, type GitChanges } from "@/features/Workbench"
import type { WorkspaceAccess } from "@/shared/hosts"
import type { ProjectReference } from "@/shared/projectReference"

type Entry = { path: string; directory: boolean }
type Listing = { entries: { name: string; directory: boolean; ignored?: boolean }[]; exact_match?: { directory: boolean } }
export type MentionMatch = Entry & { root?: FileRoot; change?: string }
type SearchResult = { key: string; location: string; matches: MentionMatch[]; pending: number; errors: number }
const visible = (path: string) => path.split("/").every(part =>
  !part.startsWith(".") && !["node_modules", "target", "dist"].includes(part))
const parentFolder = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")))

async function listFiles(access: WorkspaceAccess, directory: string, folder: string): Promise<Entry[]> {
  const list = await access.invoke<Listing>("project_files", { directory, path: folder, visible: true })
  return list.entries.filter(entry => !entry.ignored).map(entry => ({
    directory: entry.directory, path: folder ? folder + "/" + entry.name : entry.name,
  }))
}

function workspaceMatches(entries: readonly Entry[], paths: readonly { path: string; directory?: boolean }[], query: string) {
  const matches = new Map<string, Entry>()
  const add = (entry: Entry) => {
    if (entry.path.toLowerCase().includes(query) && visible(entry.path)) matches.set(entry.path, entry)
  }
  for (const entry of entries) add(entry)
  for (const { path, directory } of paths) {
    const segments = path.split("/")
    for (let depth = 1; depth < segments.length; depth++) {
      add({ path: segments.slice(0, depth).join("/"), directory: true })
    }
    add({ path, directory: directory === true })
  }
  return [...matches.values()]
}

function gitMatches(data: GitChanges | undefined, root?: FileRoot): MentionMatch[] {
  return (data?.entries ?? []).filter(entry => !entry.deleted && visible(entry.path)).map(entry => {
    const staged = ![" ", "?"].includes(entry.index)
    const unstaged = entry.worktree !== " "
    const change = entry.index === "?" ? "Untracked" : staged ? unstaged ? "Staged and unstaged" : "Staged" : "Unstaged"
    return { path: entry.path, directory: false, root, change }
  })
}

export function useMentionMatches({ directory, computerId, projectId, term, kind, browsing, within, recentFiles }: {
  directory: string; computerId: string; projectId?: string; term: string; kind?: string; browsing: boolean
  within?: MentionMatch; recentFiles?: () => ProjectReference[]
}) {
  const access = useWorkspaceAccess()
  const project = useContext(ProjectRoots)
  const roots = project?.roots.length ? project.roots : [{ computerId, directory }]
  const scopeKey = JSON.stringify([projectId, directory, computerId, access.id, roots.map(root => [root, project?.offline(root)])])
  const location = JSON.stringify([scopeKey, within?.root, within?.path])
  const key = JSON.stringify([location, term, kind])
  const [result, setResult] = useState<SearchResult>()
  const [typedResult, setTypedResult] = useState<{ key: string; match?: MentionMatch }>()
  const [changes, setChanges] = useState<{ key: string; git: Map<string, GitChanges>; recent: MentionMatch[] }>()
  // Draft edits can recreate the project context. Only a new checkout or query should restart a read.
  const readTargets = useEffectEvent(() => roots.map(root => ({
    root, matchRoot: project?.roots.length ? root : undefined,
    tree: project?.workingTrees?.find(tree => sameFileRoot(tree.root, root)),
    target: project?.roots.length ? project.accessFor(root) : access,
  })))
  const readSearch = useEffectEvent(() => ({ term, kind, within }))
  const readRecent = useEffectEvent(() => recentFiles?.() ?? [])

  useEffect(() => {
    if (!browsing) return
    let cancelled = false
    const targets = readTargets()
    const recent = readRecent()
    setChanges({ key: scopeKey, git: new Map(), recent: [] })
    for (const { root, matchRoot, target, tree } of targets) {
      if (!target) continue
      if (!tree) void target.invoke<GitChanges>("project_changes", { directory: root.directory }).then(data => {
        if (!cancelled) setChanges(previous => previous?.key === scopeKey
          ? { ...previous, git: new Map(previous.git).set(fileRootKey(root), data) } : previous)
      }, () => {})
      const paths = [...new Set(recent.filter(file => file.hostId === root.computerId &&
        file.directory === root.directory && visible(file.path)).map(file => file.path))].slice(0, 12)
      for (const folder of new Set(paths.map(parentFolder))) {
        void listFiles(target, root.directory, folder).then(entries => {
          if (cancelled) return
          const matches = paths.filter(path => entries.some(entry => !entry.directory && entry.path === path))
            .map(path => ({ path, directory: false, root: matchRoot, change: "Recently changed" }))
          if (matches.length) setChanges(previous => previous?.key === scopeKey
            ? { ...previous, recent: [...previous.recent, ...matches] } : previous)
        }, () => {})
      }
    }
    return () => { cancelled = true }
  }, [browsing, scopeKey])

  useEffect(() => {
    if (!browsing) return
    let cancelled = false
    const { term, kind, within } = readSearch()
    const candidates = readTargets().filter(({ root }) => !within?.root || sameFileRoot(root, within.root))
    const needle = within ? "" : term.toLowerCase()
    const folder = within?.path ?? parentFolder(term)
    const registered = within ? [] : candidates.flatMap(({ matchRoot }) =>
      matchRoot && projectName(matchRoot.directory).toLowerCase().includes(needle)
        ? [{ root: matchRoot, path: "", directory: true }] : [])
    setResult(previous => ({
      key, location, pending: candidates.length, errors: 0,
      matches: [...registered, ...(previous?.location === location ? previous.matches.filter(entry => entry.path) : [])],
    }))
    const timer = window.setTimeout(() => {
      if (term && !within) void resolveTypedPath(term, kind).then(match => {
        if (!cancelled) setTypedResult({ key, match })
      })
      for (const { root, matchRoot, target } of candidates) {
        const listing = target && listFiles(target, root.directory, folder)
        const search = !within && term && target ? target.invoke<{ entries: { path: string; directory?: boolean }[] }>(
          "project_search", { directory: root.directory, query: term, contents: false, directories: true }) : undefined
        void Promise.allSettled([listing, search]).then(([listing, search]) => {
          if (cancelled) return
          const matches = workspaceMatches(listing.status === "fulfilled" ? listing.value ?? [] : [],
            search.status === "fulfilled" ? search.value?.entries ?? [] : [], needle)
            .map(entry => ({ ...entry, root: matchRoot }))
          const failed = !target || (listing.status === "rejected" && (within || !term || search.status === "rejected"))
          setResult(previous => previous?.key === key ? {
            ...previous, pending: previous.pending - 1, errors: previous.errors + Number(failed),
            matches: [...previous.matches.filter(entry => !entry.path ||
              (matchRoot ? !sameFileRoot(entry.root, matchRoot) : entry.root !== undefined)), ...matches],
          } : previous)
        })
      }
    }, term && !within ? 180 : 0)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [browsing, key, location])

  const resolveTypedPath = useEffectEvent(async (path: string, kind?: string): Promise<MentionMatch | undefined> => {
    if (path.split("/").some(part => !part || part === "." || part === ".." || part === ".git") || /[\0\r\n]/.test(path)) return
    const targets = roots.filter(root => !project?.offline(root)).flatMap(root => {
      const target = project?.roots.length ? project.accessFor(root) : access
      return target ? [{ target, root, matchRoot: project?.roots.length ? root : undefined }] : []
    })
    const accepts = (directory: boolean) => kind === "file" ? !directory : kind === "folder" ? directory : true
    const candidates = await Promise.all(targets.map(async ({ target, root, matchRoot }) => {
      const listing = await target.invoke<Listing>("project_files", { directory: root.directory, path, exact: true }).catch(() => undefined)
      const match = listing?.exact_match
      if (match && accepts(match.directory)) return { path, directory: match.directory, root: matchRoot }
    }))
    const exact = candidates.filter(entry => entry !== undefined)
    if (exact.length) return exact.find(entry => entry.root?.computerId === computerId && entry.root.directory === directory)
      ?? (exact.length === 1 ? exact[0] : undefined)

    const query = path.toLowerCase()
    if (query.length < 3) return
    const results = await Promise.all(targets.map(async ({ target, root, matchRoot }) => {
      const matches = await target.invoke<{ entries: { path: string; directory?: boolean }[]; limited: boolean }>(
        "project_search", { directory: root.directory, query, contents: false, directories: true, typed: true },
      ).catch(() => undefined)
      if (!matches || matches.limited) return
      return matches.entries.filter(entry => accepts(entry.directory === true)).flatMap(entry => {
        const name = (query.includes("/") ? entry.path : entry.path.split("/").at(-1)!).toLowerCase()
        if (!name.startsWith(query)) return []
        const rank = name === query ? 0 : !entry.directory && name.replace(/\.[^.\/]+$/, "") === query ? 1 : 2
        return [{ path: entry.path, directory: entry.directory === true, root: matchRoot, rank }]
      })
    }))
    if (results.some(entries => !entries)) return
    const ranked = results.flatMap(entries => entries ?? []).sort((a, b) => a.rank - b.rank)
    if (ranked[0] && ranked[0].rank !== ranked[1]?.rank) return ranked[0]
  })

  if (!browsing) return { project, matches: [] }
  const search = result?.key === key ? result : undefined
  const priorities = changes?.key === scopeKey ? changes : undefined
  const needle = term.toLowerCase()
  const matches = new Map<string, MentionMatch>()
  const matchKey = ({ root, path }: MentionMatch) => JSON.stringify([root?.computerId, root?.directory, path])
  for (const entry of result?.location === location ? result.matches : []) {
    if (within || (entry.path || projectName(entry.root?.directory ?? "")).toLowerCase().includes(needle)) {
      matches.set(matchKey(entry), entry)
    }
  }
  const git = roots.flatMap(root => {
    if (project?.offline(root)) return []
    const tree = project?.workingTrees?.find(tree => sameFileRoot(tree.root, root))
    return gitMatches(tree?.data ?? priorities?.git.get(fileRootKey(root)), project?.roots.length ? root : undefined)
  })
  for (const entry of [...priorities?.recent ?? [], ...git]) {
    if (within ? (!within.root || sameFileRoot(entry.root, within.root)) && parentFolder(entry.path) === within.path
      : entry.path.toLowerCase().includes(needle)) matches.set(matchKey(entry), entry)
  }
  return {
    project, matches: [...matches.values()], result: search,
    typedMatch: typedResult?.key === key ? typedResult.match : undefined,
    typedPending: Boolean(term && !within && typedResult?.key !== key),
  }
}
