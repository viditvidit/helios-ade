import { useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import type { ComponentProps } from "react"
import { ComputerIcon, Folder01Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { FileTypeIcon } from "@/features/Workbench/FileTypeIcon"
import { useProjectRead } from "@/features/Workbench/useProjectRead"
import { InputGroupTextarea } from "@/components/ui/input-group"
import { useProjectSearch } from "@/features/Workbench/ProjectSearch"
import type { WorkspaceRunner } from "@/shared/runner"
import type { WorkspaceComputer } from "@/shared/hosts"

type Props = Omit<ComponentProps<typeof InputGroupTextarea>, "onChange" | "value"> & {
  directory: string
  computers?: WorkspaceRunner["computers"]
  value: string
  change: (value: string) => void
}

type Entry = { path: string; directory: boolean }
type Listing = { entries: { name: string; directory: boolean; ignored?: boolean }[] }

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

export function PromptMentions({ directory, computers, value, change, onKeyDown, ...props }: Props) {
  const field = useRef<HTMLTextAreaElement>(null)
  const selectedOption = useRef<HTMLDivElement>(null)
  const nextCaret = useRef<number | null>(null)
  const id = useId()
  const [caret, setCaret] = useState<number>()
  const [dismissed, setDismissed] = useState(false)
  const [active, setActive] = useState(0)
  const [devices, setDevices] = useState<{ directory: string; entries?: WorkspaceComputer[]; error?: true }>()
  const mention = caret === undefined || dismissed ? null
    : /(?:^|\s)@((?:(?:file|folder):)?"[^"\n]*|[^\s@"']*)$/.exec(value.slice(0, caret))
  const query = mention?.[1] ?? ""
  const filter = /^(device|file|folder):/.exec(query)?.[1]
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
    device.name.toLowerCase().includes(needle) || device.id.toLowerCase().includes(needle)).slice(0, 4) : []
  const workspaceEntries = (listingFiles.data?.entries ?? []).filter(entry => !entry.ignored).map(entry => ({
    path: folder ? folder + "/" + entry.name : entry.name, directory: entry.directory,
  }))
  const matchingPaths = workspaceMatches(workspaceEntries, search.data?.entries ?? [], needle)
    .filter(entry => filter !== "folder" || entry.directory)
    .filter(entry => filter !== "file" || !entry.directory)
    .slice(0, 8)
  const options = [
    ...matchingDevices.map(device => ({
      label: device.name, path: "", detail: device.available ? "Device" : "Device · unavailable",
      icon: <Icon icon={ComputerIcon} size={14} />, token: "@device:" + device.id,
    })),
    ...matchingPaths.map(({ path, directory }) => ({
      label: path.split("/").at(-1)!, path, detail: directory ? "Folder" : "File",
      icon: directory ? <Icon icon={Folder01Icon} size={14} /> : <FileTypeIcon path={path} />,
      token: (directory ? "@folder:" : "@file:") + (/[\s@"'\\]/.test(path) ? JSON.stringify(path) : path),
    })),
  ]
  const index = Math.min(active, options.length - 1)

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
    if (nextCaret.current === null) return
    field.current?.setSelectionRange(nextCaret.current, nextCaret.current)
    nextCaret.current = null
  }, [value])

  useLayoutEffect(() => {
    selectedOption.current?.scrollIntoView({ block: "nearest" })
  }, [index])

  function track(input: HTMLTextAreaElement) {
    const position = input.selectionStart === input.selectionEnd ? input.selectionStart : undefined
    if (position !== caret) {
      setDismissed(false)
      setActive(0)
    }
    setCaret(position)
  }

  function insert(token: string) {
    if (!mention || caret === undefined) return
    const start = caret - query.length - 1
    const suffix = value.slice(caret).replace(quoted ? /^[^"\n]*"?/ : /^[^\s@"']*/, "")
    const separator = /^\s/.test(suffix) ? "" : " "
    nextCaret.current = start + token.length + separator.length
    setDismissed(true)
    change(value.slice(0, start) + token + separator + suffix)
  }

  return <>
    {mention && <div className="prompt-mentions">
      <div id={id} role="listbox" aria-label="File, folder, and device mentions">
        {options.map((option, position) => <div
          id={`${id}-${position}`} key={option.token} ref={index === position ? selectedOption : undefined}
          role="option" aria-selected={index === position}
          title={option.path || option.label} onPointerDown={event => event.preventDefault()}
          onMouseEnter={() => setActive(position)} onClick={() => insert(option.token)}>
          {option.icon}
          <span className="prompt-mention-label">
            <span className="truncate">{option.label}</span>
            {option.path.includes("/") && <small className="truncate">{option.path.slice(0, option.path.lastIndexOf("/"))}</small>}
          </span>
          <small>{option.detail}</small>
        </div>)}
      </div>
      {search.error && listingFiles.error && <p role="status">File search unavailable. Try another search or type the path.</p>}
      {showDevices && listing?.error && <p role="status">Couldn’t load devices. Close and reopen mentions to retry.</p>}
      {!options.length && !(search.error && listingFiles.error) && !(showDevices && listing?.error) && <p role="status">
        {search.pending || (browsing && !listingFiles.data && !listingFiles.error) || (showDevices && !listing) ? "Searching…" : "No matches"}
      </p>}
    </div>}
    <InputGroupTextarea {...props} ref={field} value={value}
      aria-controls={mention ? id : undefined}
      aria-activedescendant={mention && index >= 0 ? `${id}-${index}` : undefined}
      onChange={event => {
        track(event.currentTarget)
        setDismissed(false)
        setActive(0)
        change(event.currentTarget.value)
      }}
      onSelect={event => track(event.currentTarget)}
      onBlur={() => setCaret(undefined)}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
        if (mention && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
          if (event.key === "Escape" || ((event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter") && index >= 0)) {
            event.preventDefault()
            if (event.key === "Escape") setDismissed(true)
            else if (event.key === "Enter") insert(options[index].token)
            else setActive((index + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length)
            return
          }
        }
        onKeyDown?.(event)
      }} />
  </>
}
