import { useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import type { ComponentProps } from "react"
import { ArrowLeft01Icon, ArrowRight01Icon, CommandLineIcon, ComputerIcon, CubeIcon, Folder01Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { IconButton } from "@/components/IconButton"
import { FileTypeIcon } from "@/features/Workbench"
import { useWorkspaceAccess } from "@/features/Hub"
import { composerArrow, PromptEditor } from "./PromptEditor"
import { projectName } from "@/features/Sessions"
import { ProjectRoots, sameFileRoot } from "@/features/Workbench"
import type { FileRoot } from "@/features/Sessions"
import { projectReferenceToken } from "@/shared/projectReference"
import type { Skill, WorkspaceRunner } from "@/shared/runner"
import type { WorkspaceComputer } from "@/shared/hosts"

type Command = { name: string; description: string; native?: boolean; select?: () => void; selectInline?: (draft: string) => boolean }

type Props = Pick<ComponentProps<typeof PromptEditor>, "aria-label" | "onKeyDown" | "onPasteFiles" | "placeholder" | "autoFocus" | "readOnly" | "computerName"> & {
  directory: string
  projectId?: string
  computers?: WorkspaceRunner["computers"]
  currentComputerId: string
  value: string
  change: (value: string) => void
  commands?: Command[]
  loadSkills?: () => Promise<Skill[]>
}

type Entry = { path: string; directory: boolean }
type Listing = { entries: { name: string; directory: boolean; ignored?: boolean }[] }
type Option = { label: string; path: string; detail: string; icon: React.ReactNode; token: string; author?: string; title?: string; folder?: Match } & Pick<Command, "select" | "selectInline">
type Match = Entry & { root?: FileRoot }
const matchLabel = ({ path, root }: Match) => path.split("/").at(-1) || projectName(root?.directory ?? "")

function workspaceMatches(entries: readonly Entry[], paths: readonly { path: string; directory?: boolean }[], query: string) {
  const matches = new Map<string, Entry>()
  const add = (entry: Entry) => {
    if (entry.path.toLowerCase().includes(query) &&
      entry.path.split("/").every(part => !part.startsWith(".") && !["node_modules", "target", "dist"].includes(part))) matches.set(entry.path, entry)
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

function useMentionMatches(directory: string, computerId: string, term: string, browsing: boolean, within?: Match) {
  const access = useWorkspaceAccess()
  const project = useContext(ProjectRoots)
  const { roots, accessFor } = project ?? {}
  const [result, setResult] = useState<{ key: string; matches: Match[]; pending: number; errors: number }>()
  const key = JSON.stringify([directory, computerId, term, roots, access.id, within?.root, within?.path])
  useEffect(() => {
    if (!browsing) return
    let cancelled = false
    const candidates = (roots?.length ? roots : [{ computerId, directory }])
      .filter(root => !within?.root || sameFileRoot(root, within.root))
    const needle = within ? "" : term.toLowerCase()
    const folder = within?.path ?? term.slice(0, Math.max(0, term.lastIndexOf("/")))
    const registered = within ? [] : roots?.filter(root => projectName(root.directory).toLowerCase().includes(needle))
      .map(root => ({ root, path: "", directory: true })) ?? []
    setResult({ key, matches: registered, pending: candidates.length, errors: 0 })
    const timer = window.setTimeout(() => {
      for (const candidate of candidates) {
        const target = roots?.length ? accessFor?.(candidate) : access
        const directory = candidate.directory
        const listing = async () => target?.invoke<Listing>("project_files", { directory, path: folder, visible: true })
        const search = async () => !within && term && target ? target.invoke<{ entries: { path: string; directory?: boolean }[] }>("project_search",
          { directory, query: term, contents: false, directories: true }) : undefined
        void Promise.allSettled([listing(), search()]).then(([listing, search]) => {
          if (cancelled) return
          const entries = (listing.status === "fulfilled" ? listing.value?.entries ?? [] : []).filter(entry => !entry.ignored)
            .map(entry => ({ path: folder ? folder + "/" + entry.name : entry.name, directory: entry.directory }))
          const matches = workspaceMatches(entries, search.status === "fulfilled" ? search.value?.entries ?? [] : [], needle)
            .map(entry => ({ ...entry, root: roots?.length ? candidate : undefined }))
          const failed = !target || (listing.status === "rejected" && (within || !term || search.status === "rejected"))
          setResult(previous => previous?.key === key ? {
            key, matches: [...previous.matches, ...matches], pending: previous.pending - 1, errors: previous.errors + Number(failed),
          } : previous)
        })
      }
    }, term && !within ? 180 : 0)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [access, accessFor, browsing, computerId, directory, key, roots, term, within])
  return { project, result: browsing && result?.key === key ? result : undefined }
}

export function PromptMentions({ directory, projectId, computers, currentComputerId, value, change, commands, loadSkills, computerName, onKeyDown, ...props }: Props) {
  const field = useRef<HTMLDivElement>(null)
  const selectedOption = useRef<HTMLDivElement>(null)
  const nextCaret = useRef<number | null>(null)
  const id = useId()
  const [caret, setCaret] = useState<number>()
  const [dismissed, setDismissed] = useState(false)
  const [active, setActive] = useState(0)
  const [navigation, setNavigation] = useState<{ anchor: string; folders: Match[] }>()
  const [devices, setDevices] = useState<{ projectId: string; entries?: WorkspaceComputer[]; error?: true }>()
  const [skills, setSkills] = useState<{ load: typeof loadSkills; entries?: Skill[]; error?: true }>()
  const prefix = caret === undefined || dismissed ? undefined : value.slice(0, caret)
  const mention = prefix === undefined ? null : /(?:^|\s)@((?:(?:file|folder):)?"[^"\n]*|[^\s@"']*)$/.exec(prefix)
  const slash = prefix === undefined || mention ? null : /(?:^|\s)\/([\w.:-]*)$/.exec(prefix)
  const commandSlash = slash && caret === value.length && !prefix?.slice(0, slash.index).trim()
  const trigger = mention ?? (commandSlash || loadSkills || commands?.some(command => command.native || command.selectInline) ? slash : null)
  const skillList = skills?.load === loadSkills ? skills : undefined
  const query = mention?.[1] ?? ""
  const filter = /^(device|file|folder):/.exec(query)?.[1]
  const wantSkills = Boolean(slash && loadSkills)
  const quoted = query.slice(filter ? filter.length + 1 : 0).startsWith('"')
  const term = query.slice((filter ? filter.length + 1 : 0) + Number(quoted))
  const needle = term.toLowerCase()
  const browsing = Boolean(mention && filter !== "device")
  const folders = navigation && navigation.anchor === prefix ? navigation.folders : undefined
  const within = folders?.at(-1)
  const { project, result } = useMentionMatches(directory, currentComputerId, term, browsing, within)
  const showDevices = Boolean(mention && !within && (!filter || filter === "device") && computers)
  const listing = devices?.projectId === projectId ? devices : undefined
  const matchingDevices = showDevices ? (listing?.entries ?? []).filter(device =>
    device.name.toLowerCase().includes(needle) || device.id.toLowerCase().includes(needle)).slice(0, 4) : []
  const matches = (result?.matches ?? [])
    .filter(entry => within || (filter !== "folder" || entry.directory) && (filter !== "file" || !entry.directory))
    .sort((a, b) => Number(b.directory) - Number(a.directory) ||
      Number(matchLabel(b).toLowerCase() === needle) - Number(matchLabel(a).toLowerCase() === needle) ||
      Number(matchLabel(b).toLowerCase().startsWith(needle)) - Number(matchLabel(a).toLowerCase().startsWith(needle)) ||
      Number(Boolean(a.path)) - Number(Boolean(b.path)) || matchLabel(a).localeCompare(matchLabel(b)) ||
      a.path.localeCompare(b.path) || (a.root?.computerId ?? "").localeCompare(b.root?.computerId ?? "") ||
      (a.root?.directory ?? "").localeCompare(b.root?.directory ?? ""))
  const directoryMatches = matches.filter(entry => entry.directory)
  const exactDirectories = directoryMatches.filter(entry => matchLabel(entry).toLowerCase() === needle).length
  const matchingPaths = within ? matches : [...directoryMatches.slice(0, Math.max(12, exactDirectories)),
    ...matches.filter(entry => !entry.directory).slice(0, 12)]
  const options: Option[] = [
    ...(slash ? (commands ?? []).filter(command => (commandSlash || command.native || command.selectInline) &&
      command.name.toLowerCase().startsWith(slash[1].toLowerCase())).map(command => ({
      label: "/" + command.name, path: "", detail: command.description,
      icon: <Icon icon={command.native ? CubeIcon : CommandLineIcon} size={14} className={command.native ? "text-(--skill-mention)" : undefined} />,
      token: (command.native ? "/$" : "/") + command.name, select: command.select,
      selectInline: commandSlash ? undefined : command.selectInline,
    })) : []),
    ...matchingDevices.map(device => ({
      label: device.name, path: "", detail: device.available && device.directory ? "Computer" : "Computer · unavailable",
      icon: <Icon icon={ComputerIcon} size={14} />, token: "@device:" + device.id,
    })),
    ...(wantSkills ? (skillList?.entries ?? [])
      .filter((skill, i, entries) => entries.findIndex(entry => entry.name === skill.name) === i)
        .filter(skill => skill.name.toLowerCase().includes((slash?.[1] ?? "").toLowerCase())).slice(0, 12).map(skill => {
        const separator = skill.name.lastIndexOf(":")
        return { label: skill.name.slice(separator + 1), author: separator > 0 ? skill.name.slice(0, separator) : undefined,
          path: "", detail: skill.description, icon: <Icon icon={CubeIcon} size={14} className="text-(--skill-mention)" />, token: "$" + skill.name }
      }) : []),
    ...(mention ? matchingPaths : []).map(({ path, directory, root }) => ({
      label: matchLabel({ path, root, directory }), path,
      detail: root ? `${path ? projectName(root.directory) + " · " : ""}${project?.nameFor(root)}` : directory ? "Folder" : "File",
      title: root && `${project?.nameFor(root)} · ${root.directory}${path ? "/" + path : ""}`,
      icon: directory ? <Icon icon={Folder01Icon} size={14} /> : <FileTypeIcon path={path} />,
      folder: directory ? { path, root, directory } : undefined,
      token: root ? projectReferenceToken(directory ? "folder" : "file", { hostId: root.computerId, directory: root.directory, path })
        : (directory ? "@folder:" : "@file:") + (/[\s@"'\\]/.test(path) ? JSON.stringify(path) : path),
    })),
  ]
  const index = Math.min(active, options.length - 1)
  const selectedToken = options[index]?.token

  useEffect(() => {
    if (!wantSkills || !loadSkills) return
    let cancelled = false
    void loadSkills().then(entries => {
      if (!cancelled) setSkills({ load: loadSkills, entries })
    }, () => {
      if (!cancelled) setSkills({ load: loadSkills, error: true })
    })
    return () => { cancelled = true }
  }, [wantSkills, loadSkills])

  useEffect(() => {
    if (!showDevices || !computers || !projectId) return
    let cancelled = false
    void computers(projectId).then(entries => {
      if (!cancelled) setDevices({ projectId, entries })
    }, () => {
      if (!cancelled) setDevices({ projectId, error: true })
    })
    return () => { cancelled = true }
  }, [showDevices, computers, projectId])

  useLayoutEffect(() => {
    selectedOption.current?.scrollIntoView({ block: "nearest" })
  }, [index, selectedToken, within])

  function track(position?: number) {
    if (position !== caret) {
      setDismissed(false)
      setActive(0)
      setNavigation(undefined)
    }
    setCaret(position)
  }

  function insert(option: Option) {
    if (!trigger || caret === undefined) return
    setDismissed(true)
    setNavigation(undefined)
    const start = caret - trigger[1].length - 1
    const suffix = value.slice(caret).replace(mention ? quoted ? /^[^"\n]*"?/ : /^[^\s@"']*/ : /^[\w.:-]*/, "")
    const before = value.slice(0, start)
    if (option.selectInline) {
      if (option.selectInline(before + suffix)) nextCaret.current = start
      return
    }
    if (option.select) { option.select(); return }
    const { token } = option
    const separator = /^\s/.test(suffix) ? "" : " "
    nextCaret.current = start + token.length + separator.length
    change(before + token + separator + suffix)
  }

  function enterFolder(folder: Match) {
    if (prefix === undefined) return
    setNavigation({ anchor: prefix, folders: [...folders ?? [], folder] })
    setActive(0)
  }

  function leaveFolder() {
    if (!folders?.length || prefix === undefined) return
    setNavigation(folders.length > 1 ? { anchor: prefix, folders: folders.slice(0, -1) } : undefined)
    setActive(0)
  }

  return <>
    {trigger && <div className="absolute inset-x-0 bottom-[calc(100%+4px)] z-10 max-h-[min(240px,32vh)] overflow-auto overscroll-contain rounded-[16px] border bg-popover p-1 text-popover-foreground">
      {within && <div className="sticky -top-1 z-1 flex items-center gap-2 bg-popover px-1 py-0.5">
        <IconButton label="Back to previous folder or search" title="Back (←)" size="icon-xs" tabIndex={-1}
          onPointerDown={event => event.preventDefault()} onClick={leaveFolder}><Icon icon={ArrowLeft01Icon} className="translate-y-px" /></IconButton>
        <span className="truncate text-xs font-semibold" title={within.root ? `${project?.nameFor(within.root)} · ${within.root.directory}/${within.path}` : within.path}>
          {within.path || matchLabel(within)}{within.root && ` · ${project?.nameFor(within.root)}`}
        </span>
      </div>}
      <div id={id} role="listbox" aria-label={slash ? "Commands and skills" : "File, folder, and device mentions"}>
        {options.map((option, position) => <div
          id={`${id}-${position}`} key={option.token} ref={index === position ? selectedOption : undefined}
          className="flex items-center justify-between gap-2 rounded-[11px] px-2 py-[5px] hover:bg-accent aria-selected:bg-accent [&>svg]:shrink-0 [&>img]:shrink-0 [&>button]:shrink-0"
          role="option" aria-selected={index === position}
          aria-keyshortcuts={option.folder ? "ArrowRight" : undefined}
          aria-description={option.folder ? `${option.title ?? option.path}. Press Right Arrow to browse this folder.` : option.title ?? (option.path || undefined)}
          onPointerDown={event => event.preventDefault()}
          onMouseEnter={() => setActive(position)} onClick={() => insert(option)}>
          {option.icon}
          <span className="grid min-w-0 flex-1">
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="min-w-0 truncate">{option.label}</span>
              {option.author && <small className="truncate text-[length:11px] text-muted-foreground">{option.author}</small>}
            </span>
            {!mention && <small className="truncate text-[length:11px] text-muted-foreground">{option.detail}</small>}
            {option.path.includes("/") && <small className="truncate text-[length:11px] text-muted-foreground">{option.path.slice(0, option.path.lastIndexOf("/"))}</small>}
          </span>
          {mention && <small className="min-w-0 max-w-[45%] truncate text-[length:11px] text-muted-foreground" title={option.title ?? option.detail}>{option.detail}</small>}
          {option.folder && <IconButton label={`Browse ${option.label}`} title={`Browse ${option.label} (→)`} size="icon-xs" tabIndex={-1}
            onClick={event => { event.stopPropagation(); enterFolder(option.folder!) }}><Icon icon={ArrowRight01Icon} /></IconButton>}
        </div>)}
      </div>
      {browsing && Boolean(result?.errors) && <p className="px-2 py-[5px] text-[length:11px] text-muted-foreground" role="status">{within ? "Couldn’t open this folder." : "Some folders couldn’t be searched."}</p>}
      {showDevices && listing?.error && <p className="px-2 py-[5px] text-[length:11px] text-muted-foreground" role="status">Couldn’t load devices. Close and reopen mentions to retry.</p>}
      {wantSkills && skillList?.error && <p className="px-2 py-[5px] text-[length:11px] text-muted-foreground" role="status">Couldn’t load skills. Close and reopen the list to retry.</p>}
      {!options.length && !(within && result?.errors) && !(showDevices && listing?.error) && !(wantSkills && skillList?.error) && <p className="px-2 py-[5px] text-[length:11px] text-muted-foreground" role="status">
        {(browsing && (!result || result.pending > 0)) || (showDevices && !listing) || (wantSkills && !skillList) ? "Searching…" : within ? "No visible files or folders" : "No matches"}
      </p>}
    </div>}
    <PromptEditor {...props} field={field} nextCaret={nextCaret} value={value} change={change} track={track}
      computerName={id => listing?.entries?.find(device => device.id === id)?.name ?? computerName?.(id)}
      aria-controls={trigger ? id : undefined}
      aria-activedescendant={trigger && index >= 0 ? `${id}-${index}` : undefined}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
        if (trigger && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
          const arrow = composerArrow(event.key, event.code)
          const folder = options[index]?.folder
          if (arrow === "ArrowRight" && folder) {
            event.preventDefault()
            enterFolder(folder)
            return
          }
          if (arrow === "ArrowLeft" && within) {
            event.preventDefault()
            leaveFolder()
            return
          }
          if (arrow === "ArrowUp" || arrow === "ArrowDown") {
            event.preventDefault()
            if (index >= 0) setActive((index + (arrow === "ArrowDown" ? 1 : -1) + options.length) % options.length)
            return
          }
          if (event.key === "Escape" || (event.key === "Enter" && index >= 0)) {
            event.preventDefault()
            if (event.key === "Escape") { setDismissed(true); setNavigation(undefined) }
            else insert(options[index])
            return
          }
        }
        onKeyDown?.(event)
      }} />
  </>
}
