import {
  ComputerTerminal01Icon, Delete02Icon, Edit03Icon, File01Icon, Folder01Icon, FolderTransferIcon,
  Globe02Icon, Search01Icon, UserGroupIcon, Wrench01Icon,
} from "@hugeicons/core-free-icons"
import { useEffect, useState } from "react"
import { HeliosMark } from "@/components/Brand/HeliosMark"
import { Icon } from "@/components/ui/icon"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import type { ToolAction, ToolPart } from "@/shared/runner"
import { ActivityRow, ActivityStatus } from "./TranscriptActivity"
import { ToolOutput } from "./ToolOutput"
import { ElapsedTime } from "./ElapsedTime"

const wording = {
  read: ["Reading", "Read", "file", "files"],
  edit: ["Editing", "Edited", "file", "files"],
  delete: ["Deleting", "Deleted", "file", "files"],
  move: ["Moving", "Moved", "file", "files"],
  execute: ["Running", "Ran", "command", "commands"],
  list: ["Listing", "Listed", "directory", "directories"],
  search: ["Searching for", "Searched for", "query", "queries"],
  fetch: ["Fetching", "Fetched", "page", "pages"],
} satisfies Record<ToolAction["kind"], string[]>

const actionIcons = {
  read: File01Icon, edit: Edit03Icon, delete: Delete02Icon, move: FolderTransferIcon,
  execute: ComputerTerminal01Icon, list: Folder01Icon, search: Search01Icon, fetch: Globe02Icon,
} satisfies Record<ToolAction["kind"], typeof File01Icon>

export function pendingTool(status: string) {
  return ["inProgress", "in_progress", "running", "pending"].includes(status)
}

function currentTool(parts: ToolPart[]) {
  const pending = parts.filter(part => pendingTool(part.status)).reverse()
  return pending.find(part => part.status !== "pending") ?? pending[0]
}

const nativeNames = new Set(["commandExecution", "fileChange", "webSearch", "mcpToolCall", "dynamicToolCall"])

function shortTarget(kind: ToolAction["kind"], target: string) {
  if (kind === "fetch") {
    try { const url = new URL(target); return url.host + url.pathname } catch { return target }
  }
  if (kind === "execute") return target.replace(/^(?:\/[^\s]+\/)?(?:zsh|bash|sh) -(?:lc|c) (["'])([\s\S]*)\1$/, "$2")
  if (kind === "search") return target
  return target.split(/[/\\]/).filter(Boolean).at(-1) ?? target
}

function toolLabel(part: ToolPart, live: boolean) {
  const action = part.action
  const queued = part.status === "pending" && live
  const running = live && pendingTool(part.status)
  if (!action) {
    if (running && !queued && part.activity) return part.activity
    if (part.name === "helios_delegate_task") return running ? "Delegating a task" : part.status === "completed" ? "Delegated a task" : "Delegate task"
    if (part.name === "helios_delegation_status") return running ? "Checking delegated work" : part.status === "completed" ? "Checked delegated work" : "Check delegated work"
    if (part.name === "helios_delegation_discard") return running ? "Discarding delegated work" : part.status === "completed" ? "Discarded delegated work" : "Discard delegated work"
    const path = part.locations?.[0]
    return path && !part.name.includes(shortTarget("read", path)) ? `${part.name} · ${shortTarget("read", path)}` : part.name
  }
  const [present, past, noun, plural] = wording[action.kind]
  const target = action.targets[0]
  if (!target && !nativeNames.has(part.name)) return part.name
  const subject = target ? shortTarget(action.kind, target) + (action.targets.length > 1 ? ` +${action.targets.length - 1}` : "") : noun
  if (queued || (!running && part.status !== "completed")) return target ? subject : part.name
  return `${running ? present : past} ${target ? subject : plural}`
}

function toolStatus(part: ToolPart, live: boolean) {
  if (pendingTool(part.status)) {
    if (!live) return "Outcome unknown"
    if (part.status === "pending") return "Queued"
    return "Running"
  }
  if (part.status === "completed") return undefined
  return part.status ? part.status[0].toUpperCase() + part.status.slice(1) : undefined
}

function groupLabel(parts: ToolPart[], kind: ToolAction["kind"]) {
  const [, past, noun, plural] = wording[kind]
  const distinctTargets = new Set(parts.flatMap(part => part.action?.targets ?? []))
  const count = kind !== "execute" && parts.every(part => part.action?.targets.length) ? distinctTargets.size : parts.length
  return `${past} ${count} ${count === 1 ? noun : plural}`
}

const runningNow = (part: ToolPart, live: boolean) => live && pendingTool(part.status) && part.status !== "pending"

// When this desktop first saw each step running, so the time survives remounts. A chat opened mid-step counts from when it loaded.
const runningSeen = new Map<string, number>()

/** How long the running step has taken, shown once it passes ten seconds so quick steps stay quiet. */
function RunningFor({ part }: { part: ToolPart }) {
  const [since] = useState(() => {
    const key = part.toolCallId
    const seen = key && runningSeen.get(key) || Date.now()
    if (key && !runningSeen.has(key)) {
      runningSeen.set(key, seen)
      if (runningSeen.size > 500) runningSeen.delete(runningSeen.keys().next().value!)
    }
    return seen
  })
  const [shown, setShown] = useState(() => Date.now() - since >= 10_000)
  useEffect(() => {
    if (shown) return
    const timer = window.setTimeout(() => setShown(true), since + 10_000 - Date.now())
    return () => window.clearTimeout(timer)
  }, [shown, since])
  return shown ? <span className="text-xs"><ElapsedTime runningSince={since} /></span> : null
}

/** The step's label, with a soft shimmer while it is the one running. */
function StepLabel({ part, live, label }: { part: ToolPart; live: boolean; label: string }) {
  return runningNow(part, live) ? <span className="text-shimmer">{label}</span> : label
}

function ToolMark({ part, live, monochrome }: { part: ToolPart; live: boolean; monochrome: boolean }) {
  if (runningNow(part, live)) return <HeliosMark cubesOnly size={16} loading decorative monochrome={monochrome} />
  const delegated = ["helios_delegate_task", "helios_delegation_status", "helios_delegation_discard"].includes(part.name)
  const shell = /^(?:\/[^\s]+\/)?(?:zsh|bash|sh) -(?:lc|c) /.test(part.name)
  const icon = part.action ? actionIcons[part.action.kind] : delegated ? UserGroupIcon : shell ? ComputerTerminal01Icon : Wrench01Icon
  return <Icon icon={icon} className="shrink-0" />
}

function ToolGroup({ parts, live, monochrome }: ToolActivityProps) {
  const first = parts[0]
  const grouped = parts.length > 1
  const label = grouped ? groupLabel(parts, first.action!.kind) : toolLabel(first, live)
  const status = toolStatus(first, live)
  const mark = <ToolMark part={first} live={live} monochrome={monochrome} />
  const trailing = status && <span className={first.status === "failed" ? "text-xs text-destructive" : "flex gap-2 text-xs"}>
    {status}{runningNow(first, live) && <RunningFor key={first.toolCallId} part={first} />}</span>
  if (!grouped && !first.output && !first.locations?.length && !first.action?.targets.length && label === first.name) return <ActivityStatus>
    {mark}<span className="min-w-0 flex-1 truncate" title={label}><StepLabel part={first} live={live} label={label} /></span>{trailing}
  </ActivityStatus>
  return <Collapsible className="min-w-0">
    <CollapsibleTrigger asChild><ActivityRow leading={mark} label={<StepLabel part={first} live={live} label={label} />} title={label} trailing={trailing} /></CollapsibleTrigger>
    <CollapsibleContent className="grid min-w-0 gap-2">
      {parts.map((part, index) => {
        const targets = part.action?.targets ?? []
        const name = nativeNames.has(part.name) ? [] : [part.name]
        const detail = [...new Set([...targets, ...(part.locations ?? []), ...name])]
        return <div key={part.toolCallId ?? index} className="min-w-0">
          <div className="ps-5 font-mono text-xs whitespace-pre-wrap wrap-anywhere">{detail.join("\n") || toolLabel(part, live)}</div>
          {part.output && <ToolOutput key={part.outputOmitted && JSON.stringify(part.outputOmitted)} label={`${toolLabel(part, live)} output`} omitted={part.outputOmitted}>{part.output}</ToolOutput>}
        </div>
      })}
    </CollapsibleContent>
  </Collapsible>
}

type ToolActivityProps = { parts: ToolPart[]; live: boolean; monochrome: boolean }

export function ToolActivity({ parts, live, monochrome, expandWork, summary = false }: ToolActivityProps & { expandWork?: () => void; summary?: boolean }) {
  const groups: ToolPart[][] = []
  for (const part of parts) {
    const previous = groups.at(-1)
    if (part.status === "completed" && part.action && previous?.[0].status === "completed" && previous[0].action?.kind === part.action.kind) previous.push(part)
    else groups.push([part])
  }
  const compact = expandWork && summary || expandWork && groups.length > 1 && parts.every(part => part.status === "completed" || pendingTool(part.status))
  const current = currentTool(parts) ?? parts[parts.length - 1]
  const label = toolLabel(current, live)
  return <div className="grid min-w-0 grid-cols-[minmax(0,1fr)]">{compact
    ? <ActivityRow leading={<ToolMark part={current} live={live} monochrome={monochrome} />}
      label={current.status === "pending" ? `Queued · ${label}` : <StepLabel part={current} live={live} label={label} />} trailing={<span className="flex shrink-0 gap-2 empty:hidden">
        {runningNow(current, live) && <RunningFor key={current.toolCallId} part={current} />}
        {parts.length > 1 && `+${parts.length - 1} ${parts.length === 2 ? "step" : "steps"}`}</span>}
      title={`Show all ${parts.length} actions`} onClick={expandWork} />
    : groups.map((group, index) =>
      <ToolGroup key={group[0].toolCallId ?? index} parts={group} live={live} monochrome={monochrome} />)}</div>
}
