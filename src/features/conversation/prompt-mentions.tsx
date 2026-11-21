import { useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import type { ComponentProps } from "react"
import { InputGroupTextarea } from "@/components/ui/input-group"
import { useProjectSearch } from "@/features/workbench/project-search"
import type { WorkspaceRunner } from "@/shared/runner"
import type { WorkspaceComputer } from "@/shared/hosts"

type Props = Omit<ComponentProps<typeof InputGroupTextarea>, "onChange" | "value"> & {
  directory: string
  computers?: WorkspaceRunner["computers"]
  value: string
  change: (value: string) => void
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
  const mention = caret === undefined || dismissed ? null : /(?:^|\s)@([^\s@"']*)$/.exec(value.slice(0, caret))
  const query = mention?.[1] ?? ""
  const deviceOnly = query.startsWith("device:")
  const fileOnly = query.startsWith("file:")
  const fileQuery = fileOnly ? query.slice(5) : deviceOnly ? "" : query
  const deviceQuery = (deviceOnly ? query.slice(7) : query).toLowerCase()
  const search = useProjectSearch(directory, mention ? fileQuery : "", "names", 0)
  const showDevices = Boolean(mention && !fileOnly && computers)
  const listing = devices?.directory === directory ? devices : undefined
  const matchingDevices = !fileOnly ? (listing?.entries ?? []).filter(device =>
    device.name.toLowerCase().includes(deviceQuery) || device.id.toLowerCase().includes(deviceQuery)).slice(0, 5) : []
  const options = [
    ...matchingDevices.map(device => ({ label: device.name, detail: device.available ? "Device" : "Device · unavailable", token: "@device:" + device.id })),
    ...(search.data?.entries ?? []).slice(0, 8).map(file => ({
      label: file.path, detail: "File", token: "@file:" + (/\s|["'\\]/.test(file.path) ? JSON.stringify(file.path) : file.path),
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
    const suffix = value.slice(caret).replace(/^[^\s@"']*/, "")
    const separator = /^\s/.test(suffix) ? "" : " "
    nextCaret.current = start + token.length + 1
    setDismissed(true)
    change(value.slice(0, start) + token + separator + suffix)
  }

  return <>
    {mention && <div className="prompt-mentions">
      <div id={id} role="listbox" aria-label="File and device mentions">
        {options.map((option, position) => <div
          id={`${id}-${position}`} key={option.token} ref={index === position ? selectedOption : undefined}
          role="option" aria-selected={index === position}
          title={option.label} onPointerDown={event => event.preventDefault()} onClick={() => insert(option.token)}>
          <span className="truncate">{option.label}</span><small>{option.detail}</small>
        </div>)}
      </div>
      {search.error && <p role="status">File search unavailable. Try another search or type the path.</p>}
      {showDevices && listing?.error && <p role="status">Couldn’t load devices. Close and reopen mentions to retry.</p>}
      {!options.length && !search.error && !listing?.error && <p role="status">
        {search.pending || (showDevices && !listing) ? "Searching…" : fileQuery || deviceOnly ? "No matches" : "Type a filename or device name"}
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
