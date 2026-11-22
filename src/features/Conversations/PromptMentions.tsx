import { useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import type { ComponentProps } from "react"
import { CommandLineIcon, ComputerIcon, CubeIcon, Folder01Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { FileTypeIcon } from "@/features/Workbench/FileTypeIcon"
import { useProjectRead } from "@/features/Workbench/useProjectRead"
import { PromptEditor } from "./PromptEditor"
import { useProjectSearch } from "@/features/Workbench/ProjectSearch"
import type { Skill, WorkspaceRunner } from "@/shared/runner"
import type { WorkspaceComputer } from "@/shared/hosts"

type Props = Pick<ComponentProps<typeof PromptEditor>, "aria-label" | "onKeyDown" | "onPasteFiles" | "placeholder" | "autoFocus" | "readOnly" | "computerName"> & {
  directory: string
  computers?: WorkspaceRunner["computers"]
  currentComputerId: string
  value: string
  change: (value: string) => void
  commands?: { name: string; description: string; native?: boolean; select?: () => void }[]
  loadSkills?: () => Promise<Skill[]>
}

type Entry = { path: string; directory: boolean }
type Listing = { entries: { name: string; directory: boolean; ignored?: boolean }[] }
type Option = { label: string; path: string; detail: string; icon: React.ReactNode; token: string; author?: string; select?: () => void }

function workspaceMatches(entries: readonly Entry[], paths: readonly { path: string }[], query: string) {
  const matches = new Map<string, Entry>()
  const add = (entry: Entry) => {
    if (entry.path.toLowerCase().includes(query)) matches.set(entry.path, entry)
  }

  for (const entry of entries) add(entry)
  for (const { path } of paths) {
    const segments = path.split("/")
    for (let depth = 1; depth < segments.length; depth++) {
      add({ path: segments.slice(0, depth).join("/"), directory: true })
    }
    add({ path, directory: false })
  }

  return [...matches.values()].sort((a, b) => {
    const starts = (entry: Entry) => entry.path.split("/").at(-1)!.toLowerCase().startsWith(query)
    return Number(starts(b)) - Number(starts(a)) || Number(b.directory) - Number(a.directory) || a.path.localeCompare(b.path)
  })
}

export function PromptMentions({ directory, computers, currentComputerId, value, change, commands, loadSkills, computerName, onKeyDown, ...props }: Props) {
  const field = useRef<HTMLDivElement>(null)
  const selectedOption = useRef<HTMLDivElement>(null)
  const nextCaret = useRef<number | null>(null)
  const id = useId()
  const [caret, setCaret] = useState<number>()
  const [dismissed, setDismissed] = useState(false)
  const [active, setActive] = useState(0)
  const [devices, setDevices] = useState<{ directory: string; entries?: WorkspaceComputer[]; error?: true }>()
  const [skills, setSkills] = useState<{ load: typeof loadSkills; entries?: Skill[]; error?: true }>()
  const prefix = caret === undefined || dismissed ? undefined : value.slice(0, caret)
  const mention = prefix === undefined ? null : /(?:^|\s)@((?:(?:file|folder):)?"[^"\n]*|[^\s@"']*)$/.exec(prefix)
  const slash = prefix === undefined || mention ? null : /(?:^|\s)\/([\w.:-]*)$/.exec(prefix)
  const commandSlash = slash && caret === value.length && !prefix?.slice(0, slash.index).trim()
  const trigger = mention ?? (commandSlash || loadSkills || commands?.some(command => command.native) ? slash : null)
  const skillList = skills?.load === loadSkills ? skills : undefined
  const query = mention?.[1] ?? ""
  const filter = /^(device|file|folder):/.exec(query)?.[1]
  const wantSkills = Boolean(slash && loadSkills)
  const quoted = query.slice(filter ? filter.length + 1 : 0).startsWith('"')
  const term = query.slice((filter ? filter.length + 1 : 0) + Number(quoted))
  const needle = term.toLowerCase()
  const browsing = Boolean(mention && filter !== "device")
  const folder = term.slice(0, Math.max(0, term.lastIndexOf("/")))
  const search = useProjectSearch(directory, browsing ? term : "", "names", 0)
  const listingFiles = useProjectRead<Listing>("project_files", browsing ? directory : undefined, folder)
  const showDevices = Boolean(mention && (!filter || filter === "device") && computers)
  const listing = devices?.directory === directory ? devices : undefined
  const matchingDevices = showDevices ? (listing?.entries ?? []).filter(device =>
    device.id !== currentComputerId && (device.name.toLowerCase().includes(needle) || device.id.toLowerCase().includes(needle))).slice(0, 4) : []
  const workspaceEntries = (listingFiles.data?.entries ?? []).filter(entry => !entry.ignored).map(entry => ({
    path: folder ? folder + "/" + entry.name : entry.name, directory: entry.directory,
  }))
  const matchingPaths = workspaceMatches(workspaceEntries, search.data?.entries ?? [], needle)
    .filter(entry => filter !== "folder" || entry.directory)
    .filter(entry => filter !== "file" || !entry.directory)
    .slice(0, 8)
  const options: Option[] = [
    ...(slash ? (commands ?? []).filter(command => (commandSlash || command.native) &&
      command.name.toLowerCase().startsWith(slash[1].toLowerCase())).map(command => ({
      label: "/" + command.name, path: "", detail: command.description,
      icon: <Icon icon={command.native ? CubeIcon : CommandLineIcon} size={14} data-mention-kind={command.native ? "skill" : undefined} />,
      token: (command.native ? "/$" : "/") + command.name, select: command.select,
    })) : []),
    ...matchingDevices.map(device => ({
      label: device.name, path: "", detail: device.available && device.directory ? "Delegate task" : "Device · unavailable for delegation",
      icon: <Icon icon={ComputerIcon} size={14} />, token: "@device:" + device.id,
    })),
    ...(wantSkills ? (skillList?.entries ?? [])
      .filter((skill, i, entries) => entries.findIndex(entry => entry.name === skill.name) === i)
        .filter(skill => skill.name.toLowerCase().includes((slash?.[1] ?? "").toLowerCase())).slice(0, 12).map(skill => {
        const separator = skill.name.lastIndexOf(":")
        return { label: skill.name.slice(separator + 1), author: separator > 0 ? skill.name.slice(0, separator) : undefined,
          path: "", detail: skill.description, icon: <Icon icon={CubeIcon} size={14} data-mention-kind="skill" />, token: "$" + skill.name }
      }) : []),
    ...(mention ? matchingPaths : []).map(({ path, directory }) => ({
      label: path.split("/").at(-1)!, path, detail: directory ? "Folder" : "File",
      icon: directory ? <Icon icon={Folder01Icon} size={14} /> : <FileTypeIcon path={path} />,
      token: (directory ? "@folder:" : "@file:") + (/[\s@"'\\]/.test(path) ? JSON.stringify(path) : path),
    })),
  ]
  const index = Math.min(active, options.length - 1)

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
    if (!showDevices || !computers) return
    let cancelled = false
    void computers(directory).then(entries => {
      if (!cancelled) setDevices({ directory, entries })
    }, () => {
      if (!cancelled) setDevices({ directory, error: true })
    })
    return () => { cancelled = true }
  }, [showDevices, computers, directory])

  useLayoutEffect(() => {
    selectedOption.current?.scrollIntoView({ block: "nearest" })
  }, [index])

  function track(position?: number) {
    if (position !== caret) {
      setDismissed(false)
      setActive(0)
    }
    setCaret(position)
  }

  function insert(option: Option) {
    if (!trigger || caret === undefined) return
    setDismissed(true)
    if (option.select) { option.select(); return }
    const { token } = option
    const start = caret - trigger[1].length - 1
    const suffix = value.slice(caret).replace(mention ? quoted ? /^[^"\n]*"?/ : /^[^\s@"']*/ : /^[\w.:-]*/, "")
    const separator = /^\s/.test(suffix) ? "" : " "
    nextCaret.current = start + token.length + separator.length
    change(value.slice(0, start) + token + separator + suffix)
  }

  return <>
    {trigger && <div className="prompt-mentions">
      <div id={id} role="listbox" aria-label={slash ? "Commands and skills" : "File, folder, and device mentions"}>
        {options.map((option, position) => <div
          id={`${id}-${position}`} key={option.token} ref={index === position ? selectedOption : undefined}
          role="option" aria-selected={index === position}
          title={option.path || [option.label, option.author, option.detail].filter(Boolean).join("\n")} onPointerDown={event => event.preventDefault()}
          onMouseEnter={() => setActive(position)} onClick={() => insert(option)}>
          {option.icon}
          <span className="prompt-mention-label">
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="min-w-0 truncate">{option.label}</span>
              {option.author && <small className="truncate">{option.author}</small>}
            </span>
            {!mention && <small className="truncate">{option.detail}</small>}
            {option.path.includes("/") && <small className="truncate">{option.path.slice(0, option.path.lastIndexOf("/"))}</small>}
          </span>
          {mention && <small>{option.detail}</small>}
        </div>)}
      </div>
      {mention && search.error && listingFiles.error && <p role="status">File search unavailable. Try another search or type the path.</p>}
      {showDevices && listing?.error && <p role="status">Couldn’t load devices. Close and reopen mentions to retry.</p>}
      {wantSkills && skillList?.error && <p role="status">Couldn’t load skills. Close and reopen the list to retry.</p>}
      {!options.length && !(mention && search.error && listingFiles.error) && !(showDevices && listing?.error) && !(wantSkills && skillList?.error) && <p role="status">
        {(mention && search.pending) || (browsing && !listingFiles.data && !listingFiles.error) || (showDevices && !listing) || (wantSkills && !skillList) ? "Searching…" : "No matches"}
      </p>}
    </div>}
    <PromptEditor {...props} field={field} nextCaret={nextCaret} value={value} change={change} track={track}
      computerName={id => listing?.entries?.find(device => device.id === id)?.name ?? computerName?.(id)}
      aria-controls={trigger ? id : undefined}
      aria-activedescendant={trigger && index >= 0 ? `${id}-${index}` : undefined}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
        if (trigger && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
          const up = event.code === "ArrowUp" || event.key === "ArrowUp" || event.key === "\uF700"
          const down = event.code === "ArrowDown" || event.key === "ArrowDown" || event.key === "\uF701"
          if (up || down) {
            event.preventDefault()
            if (index >= 0) setActive((index + (down ? 1 : -1) + options.length) % options.length)
            return
          }
          if (event.key === "Escape" || (event.key === "Enter" && index >= 0)) {
            event.preventDefault()
            if (event.key === "Escape") setDismissed(true)
            else insert(options[index])
            return
          }
        }
        onKeyDown?.(event)
      }} />
  </>
}
