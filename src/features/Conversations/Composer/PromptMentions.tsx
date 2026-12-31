import { DeviceIcon } from "@/components/DeviceIcon"
import { useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import type { ComponentProps } from "react"
import { ArrowLeft01Icon, ArrowRight01Icon, BubbleChatIcon, CommandLineIcon, CubeIcon, Folder01Icon, Note01Icon } from "@hugeicons/core-free-icons"
import { AppLogo, rememberAppNames } from "@/components/AppLogo"
import { Icon } from "@/components/ui/icon"
import { IconButton } from "@/components/IconButton"
import { FileTypeIcon } from "@/features/Workbench"
import { useMentionMatches, type MentionMatch } from "./useMentionMatches"
import { composerArrow, PromptEditor } from "./PromptEditor"
import { ChatMentionCatalog } from "./chatMentionCatalog"
import { projectName } from "@/features/Sessions"
import { projectReferenceToken, type ProjectReference } from "@/shared/projectReference"
import { effortLabel, reasoningEffortOptions } from "@/components/Models/ReasoningEffortSlider"
import { modelCommandQuery, modelCommands } from "@/shared/heliosCommands"
import { accountDevice } from "@/shared/devices"
import { AgentIcon } from "@/components/AgentIcon"
import type { UsageSource } from "@/shared/usage"
import { resolveReasoningEffort, type AppMention, type Model, type Skill, type WorkspaceRunner } from "@/shared/runner"
import type { ScratchpadMention } from "@/shared/scratchpads"
import type { WorkspaceComputer } from "@/shared/hosts"

type Command = { name: string; description: string; hint?: string; native?: boolean; group?: string; token?: string; select?: () => void; selectInline?: (draft: string) => boolean }

type Props = Pick<ComponentProps<typeof PromptEditor>, "aria-label" | "onKeyDown" | "onPasteFiles" | "placeholder" | "autoFocus" | "readOnly" | "computerName"> & {
  directory: string
  projectId?: string
  chatId: string
  computers?: WorkspaceRunner["computers"]
  currentComputerId: string
  value: string
  change: (value: string) => void
  commands?: Command[]
  agentLabel?: string
  loadSkills?: () => Promise<Skill[]>
  loadApps?: () => Promise<AppMention[]>
  loadScratchpads?: () => Promise<ScratchpadMention[]>
  recentFiles?: () => ProjectReference[]
  /** Models offered after `/delegate`, `/consult` and `/review`. */
  models?: readonly Model[]
  usage?: UsageSource
  /** Switches this chat's model via `/model`. */
  switchModel?: { models: readonly Model[]; current?: string; choose: (modelId: string) => void }
  /** Switches this chat's reasoning effort via `/reasoning`. */
  switchReasoning?: { model: Model; current?: string; choose: (effort?: string) => void }
  movesCode?: boolean
  /** Switches the chat’s computer through `/device`. */
  chooseComputer?: (computer: WorkspaceComputer) => void
  /** Where the mention/slash popover opens relative to the field. Defaults to `"top"`. */
  menuPlacement?: "top" | "bottom" | "auto"
}

type Option = { key?: string; group?: string; label: string; path: string; detail: string; hint?: string; icon: React.ReactNode; token: string; author?: string; title?: string; change?: string; folder?: MentionMatch; chooseEffort?: Model } & Pick<Command, "select" | "selectInline">
const inlineHeliosCommands = new Set<string>([...modelCommands, "model", "reasoning"])
const inlineModelCommand = (command: Command) => !command.select && inlineHeliosCommands.has(command.name)
const effortOptionKey = (effort?: string) => `effort:${effort ?? "default"}`
const noSubscription = () => () => {}
const noSnapshot = () => undefined
function modelAccount(model: Model) {
  return model.id.includes("/") ? model.id.split("/", 1)[0] : ""
}
function dedupeModelsByAccount(list: readonly Model[], identities: Map<string, string | undefined>, preferredHostId: string, preferredModelId?: string) {
  const chosen = new Map<string, Model>()
  const score = (model: Model) => (model.id === preferredModelId ? 2 : 0) + ((accountDevice(modelAccount(model))?.hostId ?? "local") === preferredHostId ? 1 : 0)
  for (const model of list) {
    const account = modelAccount(model)
    const key = `${model.providerKind ?? "codex"}/${identities.get(account) ?? account}/${model.id.slice(account.length + 1)}`
    const existing = chosen.get(key)
    if (!existing || score(model) > score(existing)) chosen.set(key, model)
  }
  return [...chosen.values()]
}
function multiAccountProviders(list: readonly Model[], identities: Map<string, string | undefined>) {
  const byKind = new Map<string, Set<string>>()
  for (const model of list) {
    const kind = model.providerKind ?? "codex"
    const account = modelAccount(model)
    const accounts = byKind.get(kind) ?? new Set<string>()
    accounts.add(identities.get(account) ?? account)
    byKind.set(kind, accounts)
  }
  return new Set([...byKind].filter(([, accounts]) => accounts.size > 1).map(([kind]) => kind))
}
const dedupeOptions = (entries: Option[]) => {
  const seen = new Set<string>()
  return entries.filter(entry => {
    const key = optionKey(entry)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
const optionKey = (option: Option) => option.key ?? option.token
const optionId = (base: string, key: string) => `${base}-${encodeURIComponent(key)}`
const matchLabel = ({ path, root }: MentionMatch) => path.split("/").at(-1) || projectName(root?.directory ?? "")
function slashRank(name: string, query: string) {
  const full = name.toLowerCase()
  const label = full.slice(full.lastIndexOf(":") + 1)
  if (!query || label === query || full === query) return 0
  if (label.startsWith(query) || full.startsWith(query)) return 1
  if (label.split(/[.-]/).includes(query)) return 2
  if (full.includes(query)) return 3
  return Infinity
}
const scratchpadAge = (timestamp: number) => {
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000))
  return minutes < 1 ? "Now" : minutes < 60 ? `${minutes}m` : minutes < 1440 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 1440)}d`
}

export function PromptMentions({ directory, projectId, chatId, computers, currentComputerId, value, change, commands, agentLabel, loadSkills, loadApps, loadScratchpads, recentFiles, models, usage, switchModel, switchReasoning, movesCode, chooseComputer, menuPlacement = "top", computerName, onKeyDown, ...props }: Props) {
  const listChats = useContext(ChatMentionCatalog)
  const usageAccounts = useSyncExternalStore(usage?.subscribe ?? noSubscription, usage?.getSnapshot ?? noSnapshot)?.accounts
  const accountIdentities = useMemo(() => new Map(usageAccounts?.map(account => [account.id, account.accountKey])), [usageAccounts])
  const field = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const nextCaret = useRef<number | null>(null)
  const selection = useRef<{ start: number; end: number; value: string } | undefined>(undefined)
  const id = useId()
  const [caret, setCaret] = useState<number>()
  useEffect(() => {
    const editor = field.current
    if (!editor) return
    const insertReference = (event: Event) => {
      if (props.readOnly) return
      const text = (event as CustomEvent<string>).detail
      const saved = selection.current
      const start = saved?.value === value ? saved.start : value.length
      const end = saved?.value === value ? saved.end : start
      const before = value.slice(0, start), after = value.slice(end)
      const prefix = before && !/\s$/.test(before) ? " " : ""
      // The caret goes after one space. WebKit moves a caret placed directly after a trailing mention in front of it.
      const spaced = /^[^\S\n]/.test(after)
      const inserted = prefix + text + (spaced || /\s$/.test(text) ? "" : " ")
      event.preventDefault()
      nextCaret.current = start + inserted.length + Number(spaced)
      editor.focus({ preventScroll: true })
      change(before + inserted + after)
    }
    editor.addEventListener("helios-insert-reference", insertReference)
    return () => editor.removeEventListener("helios-insert-reference", insertReference)
  }, [value, change, props.readOnly])
  const [dismissedAt, setDismissedAt] = useState<number | null>(null)
  const [active, setActive] = useState<string>()
  const [navigation, setNavigation] = useState<{ anchor: string; folders: MentionMatch[] }>()
  const [effortPicker, setEffortPicker] = useState<{ anchor: string; model: Model }>()
  const [devices, setDevices] = useState<{ projectId: string; entries?: WorkspaceComputer[]; error?: true }>()
  const [skills, setSkills] = useState<{ load: typeof loadSkills; entries?: Skill[]; error?: true }>()
  const [apps, setApps] = useState<{ load: typeof loadApps; entries: AppMention[] }>()
  const [scratchpads, setScratchpads] = useState<{ load: typeof loadScratchpads; entries: ScratchpadMention[]; error?: true }>()
  const prefix = caret === undefined || props.readOnly ? undefined : value.slice(0, caret)
  const modelQuery = prefix === undefined || !models?.length ? undefined : modelCommandQuery(prefix)
  const switchModelQuery = prefix === undefined || !switchModel?.models.length ? null : /(?:^|\s)\/model\s([^\s@]*)$/i.exec(prefix)
  const switchReasoningQuery = prefix === undefined || !switchReasoning ? null : /(?:^|\s)\/reasoning\s([^\s@]*)$/i.exec(prefix)
  const deviceQuery = prefix === undefined || !chooseComputer || caret !== value.length ? null : /^\s*\/device\s([^\s@]*)$/i.exec(prefix)
  const strictMention = prefix === undefined || modelQuery || switchModelQuery || switchReasoningQuery || deviceQuery ? null
    : /(?:^|\s)@((?:chat|scratchpad):[^{}\n@"]*)$/.exec(prefix)
      ?? /(?:^|\s)@((?:(?:file|folder|chat|scratchpad):)?"[^"\n]*"?|[^\s@"']*)$/.exec(prefix)
  const activeStrictMention = strictMention && caret !== undefined && dismissedAt === caret - strictMention[1].length - 1 ? null : strictMention
  const rawSlash = prefix === undefined || activeStrictMention ? null : /(?:^|\s)\/([\w.:-]*)$/.exec(prefix)
  const rawMention = strictMention ?? (prefix === undefined || rawSlash || modelQuery || switchModelQuery || switchReasoningQuery || deviceQuery ? null
    : /(?:^|\s)@((?!(?:device|file|folder|project-file|project-folder|app):)[^\s@"'{}][^{}\n@"]*)$/.exec(prefix))
  const mentionStart = rawMention && caret !== undefined ? caret - rawMention[1].length - 1 : undefined
  const mention = mentionStart !== undefined && dismissedAt === mentionStart ? null : rawMention
  const slashStart = rawSlash && caret !== undefined ? caret - rawSlash[1].length - 1 : undefined
  const slash = slashStart !== undefined && dismissedAt === slashStart ? null : rawSlash
  const slashQuery = slash?.[1].toLowerCase() ?? ""
  const commandSlash = slash && caret === value.length && !prefix?.slice(0, slash.index).trim()
  const modelStart = modelQuery && caret !== undefined ? caret - modelQuery.term.length - 1 : undefined
  const modelTrigger = modelQuery && dismissedAt !== modelStart ? ["", modelQuery.term] as const : null
  const choosingEffort = modelTrigger && effortPicker && effortPicker.anchor === prefix ? effortPicker.model : undefined
  const switchModelStart = switchModelQuery && caret !== undefined ? caret - switchModelQuery[1].length - 1 : undefined
  const switchModelTrigger = switchModelQuery && dismissedAt !== switchModelStart ? ["", switchModelQuery[1]] as const : null
  const switchReasoningStart = switchReasoningQuery && caret !== undefined ? caret - switchReasoningQuery[1].length - 1 : undefined
  const switchReasoningTrigger = switchReasoningQuery && dismissedAt !== switchReasoningStart ? ["", switchReasoningQuery[1]] as const : null
  const deviceStart = deviceQuery && caret !== undefined ? caret - deviceQuery[1].length - 1 : undefined
  const deviceTrigger = deviceQuery && dismissedAt !== deviceStart ? ["", deviceQuery[1]] as const : null
  const pickerTrigger = modelTrigger ?? switchModelTrigger ?? switchReasoningTrigger ?? deviceTrigger
  const trigger = mention ?? pickerTrigger ?? (commandSlash || loadSkills || commands?.some(command => command.native || command.selectInline || inlineModelCommand(command)) ? slash : null)
  const triggerStart = trigger ? (mention ? mentionStart : modelTrigger ? modelStart : switchModelTrigger ? switchModelStart : switchReasoningTrigger ? switchReasoningStart : deviceTrigger ? deviceStart : slashStart) : undefined
  const skillList = skills?.load === loadSkills ? skills : undefined
  const skillNames = useMemo(() => skillList?.entries?.map(skill => skill.name), [skillList])
  const query = mention?.[1] ?? ""
  const filter = /^(device|file|folder|chat|scratchpad|app):/.exec(query)?.[1]
  const wantSkills = Boolean(slash && loadSkills)
  const pathQuery = query.slice(filter ? filter.length + 1 : 0)
  const quoted = pathQuery.startsWith('"')
  const closedQuote = quoted && pathQuery.length > 1 && pathQuery.endsWith('"')
  const term = quoted ? pathQuery.slice(1, closedQuote ? -1 : undefined) : pathQuery
  const needle = term.toLowerCase()
  const browsing = Boolean(mention && filter !== "device" && filter !== "chat" && filter !== "scratchpad" && filter !== "app" && (quoted || !/\s/.test(term)))
  const folders = navigation && navigation.anchor === prefix ? navigation.folders : undefined
  const within = folders?.at(-1)
  const { project, result, matches: found, typedMatch, typedPending } = useMentionMatches({
    directory, computerId: currentComputerId, projectId, term, kind: filter, browsing, within, recentFiles,
  })
  const showDevices = Boolean((deviceTrigger || (mention && !within && (!filter || filter === "device"))) && computers && projectId)
  const listing = devices?.projectId === projectId ? devices : undefined
  const deviceNeedle = deviceTrigger ? deviceTrigger[1].toLowerCase() : needle
  const matchingDevices = showDevices ? (listing?.entries ?? []).filter(device =>
    device.name.toLowerCase().includes(deviceNeedle) || device.id.toLowerCase().includes(deviceNeedle)).slice(0, deviceTrigger ? 12 : 4) : []
  const matchingChats = mention && !within && (filter === "chat" || !filter && needle) ? [...listChats().values()]
    .filter(chat => chat.id !== chatId && chat.title.toLowerCase().includes(needle))
    .sort((a, b) => Number(b.currentProject) - Number(a.currentProject) ||
      Number(b.title.toLowerCase().startsWith(needle)) - Number(a.title.toLowerCase().startsWith(needle)) ||
      b.updatedAt - a.updatedAt || a.title.localeCompare(b.title)).slice(0, 12) : []
  const wantApps = Boolean(mention && !within && loadApps && (!filter || filter === "app"))
  const matchingApps = wantApps && apps && apps.load === loadApps ? apps.entries.filter(app =>
    app.name.toLowerCase().includes(needle) || app.slug.includes(needle)).slice(0, filter === "app" ? 12 : 5) : []
  const wantScratchpads = Boolean(mention && !within && loadScratchpads && (!filter || filter === "scratchpad"))
  const scratchpadList = scratchpads?.load === loadScratchpads ? scratchpads : undefined
  const matchingScratchpads = wantScratchpads && scratchpadList ? scratchpadList.entries
    .filter(pad => pad.title.toLowerCase().includes(needle))
    .sort((a, b) => Number(b.title.toLowerCase().startsWith(needle)) - Number(a.title.toLowerCase().startsWith(needle)) ||
      b.updatedAt - a.updatedAt || a.title.localeCompare(b.title))
    .slice(0, filter === "scratchpad" ? 12 : 4) : []
  const matches = found
    .filter(entry => within || (filter !== "folder" || entry.directory) && (filter !== "file" || !entry.directory))
    .sort((a, b) => Number(Boolean(b.change)) - Number(Boolean(a.change)) ||
      Number(b.directory) - Number(a.directory) ||
      Number(matchLabel(b).toLowerCase() === needle) - Number(matchLabel(a).toLowerCase() === needle) ||
      Number(matchLabel(b).toLowerCase().startsWith(needle)) - Number(matchLabel(a).toLowerCase().startsWith(needle)) ||
      Number(Boolean(a.path)) - Number(Boolean(b.path)) || matchLabel(a).localeCompare(matchLabel(b)) ||
      a.path.localeCompare(b.path) || (a.root?.computerId ?? "").localeCompare(b.root?.computerId ?? "") ||
      (a.root?.directory ?? "").localeCompare(b.root?.directory ?? ""))
  const directoryMatches = matches.filter(entry => entry.directory)
  const exactDirectories = directoryMatches.filter(entry => matchLabel(entry).toLowerCase() === needle).length
  const matchingPaths = within ? matches : [...directoryMatches.slice(0, Math.max(12, exactDirectories)),
    ...matches.filter(entry => !entry.directory).slice(0, 12)]
  const fileOption = ({ path, directory, root, change }: MentionMatch): Option => ({
    label: matchLabel({ path, root, directory }), path, change,
    detail: root ? `${path ? projectName(root.directory) + " · " : ""}${project?.nameFor(root)}` : directory ? "Folder" : "File",
    title: root && `${project?.nameFor(root)} · ${root.directory}${path ? "/" + path : ""}`,
    icon: directory ? <Icon icon={Folder01Icon} size={14} /> : <FileTypeIcon path={path} />,
    folder: directory ? { path, root, directory } : undefined,
    token: root ? projectReferenceToken(directory ? "folder" : "file", { hostId: root.computerId, directory: root.directory, path })
      : (directory ? "@folder:" : "@file:") + (/[\s@"'\\]/.test(path) ? JSON.stringify(path) : path),
  })
  const typedOption = typedMatch && fileOption(typedMatch)
  const fileOptions = browsing ? matchingPaths.map(fileOption).filter(option => option.token !== typedOption?.token) : []
  const matchingCommands = slash ? (commands ?? []).filter(command => (commandSlash || command.native || command.selectInline || inlineModelCommand(command)) &&
    slashRank(command.name, slashQuery) < Infinity) : []
  const toCommandOption = (command: Command, group: string): Option => {
    const token = command.token ?? (command.native ? "/$" : "/") + command.name
    return {
      key: `${group}:${token}`, group, label: "/" + command.name, hint: command.hint, path: "", detail: command.description,
      title: [("/" + command.name), command.hint, command.description].filter(Boolean).join(" — "),
      icon: <Icon icon={command.native ? CubeIcon : CommandLineIcon} size={14} className={command.native ? "text-(--skill-mention)" : undefined} />,
      token, select: command.select, selectInline: commandSlash ? undefined : command.selectInline,
    }
  }
  const sortGroup = <T extends { name: string }>(entries: T[]) => slashQuery
    ? entries.slice().sort((a, b) => slashRank(a.name, slashQuery) - slashRank(b.name, slashQuery)) : entries
  const agentCommandGroup = agentLabel || "Agent"
  const agentCommands = sortGroup(matchingCommands.filter(command => (command.group ?? (command.native ? agentCommandGroup : "Helios")) !== "Helios"))
  const heliosMatched = sortGroup(matchingCommands.filter(command => (command.group ?? (command.native ? agentCommandGroup : "Helios")) === "Helios"))
  const skillMatched = wantSkills ? sortGroup((skillList?.entries ?? []).filter(skill => slashRank(skill.name, slashQuery) < Infinity)) : []
  const agentOptions = dedupeOptions(agentCommands.map(command => toCommandOption(command, command.group ?? agentCommandGroup)))
  const heliosOptions = dedupeOptions(heliosMatched.map(command => toCommandOption(command, "Helios")))
  const skillOptions = dedupeOptions(skillMatched.map(skill => {
    const separator = skill.name.lastIndexOf(":")
    const label = "/" + skill.name.slice(separator + 1)
    return {
      key: `Skills:$${skill.name}`, group: "Skills", label, author: separator > 0 ? skill.name.slice(0, separator) : undefined,
      path: "", detail: skill.description, icon: <Icon icon={CubeIcon} size={14} className="text-(--skill-mention)" />, token: "$" + skill.name,
    }
  }))
  const bestRank = (entries: readonly { name: string }[]) => entries.reduce((best, entry) => Math.min(best, slashRank(entry.name, slashQuery)), Infinity)
  const orderedGroups = slashQuery
    ? [
        { order: 0, rank: bestRank(agentCommands), options: agentOptions },
        { order: 1, rank: bestRank(heliosMatched), options: heliosOptions },
        { order: 2, rank: bestRank(skillMatched), options: skillOptions },
      ].sort((a, b) => a.rank - b.rank || a.order - b.order)
    : [{ options: agentOptions }, { options: heliosOptions }, { options: skillOptions }]
  const commandOptions: Option[] = orderedGroups.flatMap(group => group.options)
  const modelNeedle = modelTrigger?.[1].toLowerCase() ?? ""
  const commandPool = useMemo(() => modelTrigger ? dedupeModelsByAccount(models ?? [], accountIdentities, currentComputerId) : [], [modelTrigger, models, accountIdentities, currentComputerId])
  const commandMultiAccounts = modelTrigger ? multiAccountProviders(commandPool, accountIdentities) : undefined
  const modelOptions: Option[] = choosingEffort
    ? reasoningEffortOptions(choosingEffort).map(effort => ({
        key: effortOptionKey(effort),
        label: effortLabel(effort, choosingEffort.reasoningEffortLabels),
        hint: effort && effort === choosingEffort.defaultReasoningEffort ? "Default" : undefined,
        path: "",
        detail: "",
        icon: null,
        token: (modelQuery?.after ? "" : " ") + "@model:" + choosingEffort.id + (effort ? "#" + effort : ""),
      }))
    : modelTrigger ? commandPool.filter(model => !modelNeedle ||
      model.name.toLowerCase().includes(modelNeedle) || (model.provider ?? "").toLowerCase().includes(modelNeedle)).slice(0, 12).map(model => {
      const computer = accountDevice(model.id.split("/")[0])?.hostId ?? "local"
      const remote = computer === currentComputerId ? undefined : computerName?.(computer) ?? computer
      const efforts = reasoningEffortOptions(model)
      const showAccount = commandMultiAccounts!.has(model.providerKind ?? "codex")
      return {
        key: model.id,
        label: model.name,
        hint: showAccount ? [model.provider, remote].filter(Boolean).join(" · ") || undefined : undefined,
        path: "",
        detail: "",
        title: [model.name, model.provider, remote].filter(Boolean).join(" · "),
        icon: <AgentIcon agent={model.providerKind ?? "codex"} identity={model.agentId ?? model.provider} compact size={14} />,
        token: (modelQuery?.after ? "" : " ") + "@model:" + model.id,
        chooseEffort: efforts.length > 1 ? model : undefined,
      }
    }) : []
  const removeSlashCommand = (match: RegExpExecArray) => {
    if (caret === undefined) return
    const cmdStart = match.index + match[0].indexOf("/")
    const before = value.slice(0, cmdStart)
    const after = value.slice(caret).replace(/^[\w.:-]*/, "")
    const next = before.endsWith(" ") && after.startsWith(" ") ? before + after.slice(1) : before + after
    nextCaret.current = cmdStart
    change(next)
  }
  const switchModelNeedle = switchModelTrigger?.[1].toLowerCase() ?? ""
  const switchPool = useMemo(() => switchModelTrigger && switchModel ? dedupeModelsByAccount(switchModel.models, accountIdentities, currentComputerId, switchModel.current) : [], [switchModelTrigger, switchModel, accountIdentities, currentComputerId])
  const switchMultiAccounts = switchModelTrigger && switchModel ? multiAccountProviders(switchPool, accountIdentities) : undefined
  const switchModelOptions: Option[] = switchModelTrigger && switchModel ? switchPool
    .filter(model => !switchModelNeedle || model.name.toLowerCase().includes(switchModelNeedle) || (model.provider ?? "").toLowerCase().includes(switchModelNeedle))
    .slice(0, 24).map(model => ({
      key: model.id,
      label: model.name,
      hint: [switchMultiAccounts!.has(model.providerKind ?? "codex") ? model.provider : undefined, model.id === switchModel.current ? "Current" : undefined].filter(Boolean).join(" · ") || undefined,
      path: "",
      detail: "",
      title: [model.name, model.provider].filter(Boolean).join(" · "),
      icon: <AgentIcon agent={model.providerKind ?? "codex"} identity={model.agentId ?? model.provider} compact size={14} />,
      token: model.id,
      select: () => { removeSlashCommand(switchModelQuery!); switchModel.choose(model.id) },
    })) : []
  const switchReasoningNeedle = switchReasoningTrigger?.[1].toLowerCase() ?? ""
  const switchReasoningEffective = switchReasoning ? resolveReasoningEffort(switchReasoning.model, switchReasoning.current) : undefined
  const switchReasoningOptions: Option[] = switchReasoningTrigger && switchReasoning ? reasoningEffortOptions(switchReasoning.model)
    .filter(effort => {
      const label = effortLabel(effort, switchReasoning.model.reasoningEffortLabels).toLowerCase()
      return !switchReasoningNeedle || label.includes(switchReasoningNeedle) || (effort ?? "default").toLowerCase().includes(switchReasoningNeedle)
    }).map(effort => ({
      key: effortOptionKey(effort),
      label: effortLabel(effort, switchReasoning.model.reasoningEffortLabels),
      hint: effort === switchReasoningEffective ? "Current" : effort && effort === switchReasoning.model.defaultReasoningEffort ? "Default" : undefined,
      path: "",
      detail: "",
      icon: null,
      token: effort ?? "default",
      select: () => { removeSlashCommand(switchReasoningQuery!); switchReasoning.choose(effort) },
    })) : []
  const deviceOptions: Option[] = deviceTrigger ? matchingDevices.filter(device => device.available && device.id !== currentComputerId).map(device => ({
    label: device.name, path: "", detail: movesCode ? "Copy commits and edits to a new worktree" : "Run the next turn here",
    icon: <DeviceIcon computerId={device.id} size={14} />, token: "@device:" + device.id,
    select: () => { change(""); chooseComputer?.(device) },
  })) : []
  const options: Option[] = modelTrigger ? modelOptions : switchModelTrigger ? switchModelOptions : switchReasoningTrigger ? switchReasoningOptions : deviceTrigger ? deviceOptions : [
    ...commandOptions,
    ...(typedOption ? [typedOption] : []),
    ...fileOptions.filter(option => option.change),
    ...matchingApps.map(app => ({
      label: app.name, path: "", detail: `App · ${app.defaultAccount ?? app.accounts[0]}${app.accounts.length > 1 ? ` +${app.accounts.length - 1}` : ""}`, title: app.accounts.join(", "),
      icon: <AppLogo slug={app.slug} name={app.name} className="size-3.5 rounded-none p-0" />,
      token: "@app:" + app.slug,
    })),
    ...matchingScratchpads.map(pad => ({
      label: pad.title, path: "", detail: `Scratchpad · ${scratchpadAge(pad.updatedAt)}`, title: pad.title,
      icon: <Icon icon={Note01Icon} size={14} className="text-(--scratchpad-mention)" />,
      token: `@scratchpad:{${pad.id}}`,
    })),
    ...matchingDevices.map(device => ({
      label: device.name, path: "", detail: device.available && device.directory ? "Computer" : "Computer · unavailable",
      icon: <DeviceIcon computerId={device.id} size={14} />, token: "@device:" + device.id,
    })),
    ...fileOptions.filter(option => !option.change),
    ...(mention && !query && !within && (scratchpadList?.entries.length ?? 0) > 4 ? [{
      label: "Scratchpads", path: "", detail: "Search project scratchpads", icon: <Icon icon={Note01Icon} size={14} className="text-(--scratchpad-mention)" />, token: "@scratchpad:",
    }] : []),
    ...(mention && !query && !within && listChats().size ? [{
      label: "Chats", path: "", detail: "Search across projects", icon: <Icon icon={BubbleChatIcon} size={14} />, token: "@chat:",
    }] : []),
    ...matchingChats.map(chat => ({
      label: chat.title, path: "", detail: chat.detail, title: chat.detail,
      icon: <Icon icon={BubbleChatIcon} size={14} />, token: `@chat:{${chat.id}}`,
    })),
  ]
  const activeFound = active !== undefined && options.some(option => optionKey(option) === active)
  const index = options.length ? (activeFound ? options.findIndex(option => optionKey(option) === active) : 0) : -1
  const activeOptionKey = index >= 0 ? optionKey(options[index]) : undefined
  const loading = Boolean((browsing && (!result || result.pending > 0 || typedPending)) || (showDevices && !listing) || (wantScratchpads && !scratchpadList) || (wantSkills && !skillList))
  const hasError = Boolean((browsing && result?.errors) || (showDevices && listing?.error) || (wantScratchpads && scratchpadList?.error) || (wantSkills && skillList?.error))
  const menuOpen = Boolean(trigger && (options.length > 0 || loading || hasError || within))

  // Pin active selection to its stable key so late command updates above it do not change what Enter inserts.
  useEffect(() => {
    if (!menuOpen) { if (active !== undefined) setActive(undefined); return }
    if (activeOptionKey && !activeFound) setActive(activeOptionKey)
  }, [menuOpen, active, activeFound, activeOptionKey])

  useEffect(() => {
    if (slashStart !== undefined && menu.current) menu.current.scrollTop = 0
  }, [slashStart, slashQuery])

  useEffect(() => {
    if (dismissedAt !== null && dismissedAt !== mentionStart && dismissedAt !== slashStart && dismissedAt !== modelStart && dismissedAt !== switchModelStart && dismissedAt !== switchReasoningStart && dismissedAt !== deviceStart) setDismissedAt(null)
  }, [dismissedAt, mentionStart, slashStart, modelStart, switchModelStart, switchReasoningStart, deviceStart])

  useEffect(() => {
    // Reload each time the menu opens, so apps turned on in project settings appear without reopening the chat.
    if (!wantApps || !loadApps) return
    let cancelled = false
    void loadApps().then(entries => {
      rememberAppNames(entries)
      if (!cancelled) setApps({ load: loadApps, entries })
    }, () => { if (!cancelled) setApps({ load: loadApps, entries: [] }) })
    return () => { cancelled = true }
  }, [wantApps, loadApps])

  useEffect(() => {
    if (!wantScratchpads || !loadScratchpads) return
    let cancelled = false
    void loadScratchpads().then(entries => {
      if (!cancelled) setScratchpads({ load: loadScratchpads, entries })
    }, () => { if (!cancelled) setScratchpads({ load: loadScratchpads, entries: [], error: true }) })
    return () => { cancelled = true }
  }, [wantScratchpads, loadScratchpads])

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

  function track(position?: number) {
    if (position !== caret) {
      setActive(undefined)
      setNavigation(undefined)
      setEffortPicker(undefined)
    }
    setCaret(position)
  }

  function insertToken(token: string, start: number, afterCaret: string) {
    const suffix = mention && closedQuote ? afterCaret
      : afterCaret.replace(mention ? quoted ? /^[^"\n]*"?/ : /^[^\s@"']*/ : /^[\w.:-]*/, "")
    const before = value.slice(0, start)
    const separator = /^\s/.test(suffix) ? "" : " "
    nextCaret.current = start + token.length + separator.length
    change(before + token + separator + suffix)
  }

  function insert(option: Option) {
    if (!trigger || caret === undefined) return
    if (option.chooseEffort) {
      setEffortPicker({ anchor: prefix ?? "", model: option.chooseEffort })
      setActive(effortOptionKey(resolveReasoningEffort(option.chooseEffort)))
      return
    }
    const start = caret - trigger[1].length - 1
    setDismissedAt(option.select ? start : null)
    setNavigation(undefined)
    setEffortPicker(undefined)
    const afterCaret = value.slice(caret)
    const suffix = mention && closedQuote ? afterCaret
      : afterCaret.replace(mention ? quoted ? /^[^"\n]*"?/ : /^[^\s@"']*/ : /^[\w.:-]*/, "")
    const before = value.slice(0, start)
    if (option.selectInline) {
      if (option.selectInline(before + suffix)) nextCaret.current = start
      return
    }
    if (option.select) { option.select(); return }
    const { token } = option
    // A prefix such as `@chat:` or `@device:` keeps the caret after it so its list opens.
    if (token.endsWith(":")) {
      nextCaret.current = start + token.length
      change(before + token + suffix)
      setCaret(nextCaret.current)
      return
    }
    insertToken(token, start, afterCaret)
  }

  function enterFolder(folder: MentionMatch) {
    if (prefix === undefined) return
    setNavigation({ anchor: prefix, folders: [...folders ?? [], folder] })
    setActive(undefined)
  }

  function leaveFolder() {
    if (!folders?.length || prefix === undefined) return
    setNavigation(folders.length > 1 ? { anchor: prefix, folders: folders.slice(0, -1) } : undefined)
    setActive(undefined)
  }

  const [openBelow, setOpenBelow] = useState(false)
  useLayoutEffect(() => {
    if (!menuOpen || menuPlacement !== "auto") { setOpenBelow(false); return }
    const editor = field.current
    if (!editor) return
    const rect = editor.getBoundingClientRect()
    let ancestor = editor.parentElement
    while (ancestor && ancestor !== document.documentElement) {
      const overflowY = getComputedStyle(ancestor).overflowY
      if (overflowY === "auto" || overflowY === "scroll") break
      ancestor = ancestor.parentElement
    }
    const bounds = ancestor && ancestor !== document.documentElement
      ? ancestor.getBoundingClientRect()
      : { top: 0, bottom: window.innerHeight }
    const spaceAbove = rect.top - bounds.top
    const spaceBelow = bounds.bottom - rect.bottom
    setOpenBelow(spaceAbove < 260 && spaceBelow > spaceAbove)
  }, [menuOpen, menuPlacement])
  const placeBelow = menuPlacement === "bottom" || (menuPlacement === "auto" && openBelow)

  return <>
    {menuOpen && <div ref={menu} data-browser-overlay onPointerDown={event => event.preventDefault()} onMouseDown={event => event.preventDefault()} className={`absolute inset-x-0 ${placeBelow ? "top-[calc(100%+4px)]" : "bottom-[calc(100%+4px)]"} z-10 max-h-[min(240px,32vh)] touch-pan-y overflow-auto overscroll-contain rounded-[16px] border bg-popover p-1 text-popover-foreground select-none`}>
      {within && <div className="sticky -top-1 z-1 flex items-center gap-2 bg-popover px-1 py-0.5">
        <IconButton label="Back to previous folder or search" title="Back (←)" size="icon-xs" tabIndex={-1}
          onClick={leaveFolder}><Icon icon={ArrowLeft01Icon} className="translate-y-px" /></IconButton>
        <span className="truncate text-xs font-semibold" title={within.root ? `${project?.nameFor(within.root)} · ${within.root.directory}/${within.path}` : within.path}>
          {within.path || matchLabel(within)}{within.root && ` · ${project?.nameFor(within.root)}`}
        </span>
      </div>}
      {choosingEffort && <div className="sticky -top-1 z-1 flex items-center gap-1.5 bg-popover px-1 py-0.5">
        <IconButton label="Back to models" title="Back (←)" size="icon-xs" tabIndex={-1}
          onClick={() => { setEffortPicker(undefined); setActive(choosingEffort.id) }}><Icon icon={ArrowLeft01Icon} className="translate-y-px" /></IconButton>
        <AgentIcon agent={choosingEffort.providerKind ?? "codex"} identity={choosingEffort.agentId ?? choosingEffort.provider} compact size={14} />
        <span className="truncate text-xs font-semibold">{choosingEffort.name}</span>
        <span className="text-[11px] text-muted-foreground">Reasoning</span>
      </div>}
      <div id={id} role="listbox" aria-label={choosingEffort ? `Reasoning effort for ${choosingEffort.name}` : switchReasoningTrigger ? "Reasoning effort" : modelTrigger || switchModelTrigger ? "Models" : deviceTrigger ? "Computers" : slash ? "Commands and skills" : "File, folder, computer, scratchpad, and chat mentions"}>
        {(() => {
          const renderOption = (option: Option, position: number) => {
            const key = optionKey(option)
            return <div
            id={optionId(id, key)} key={key}
            className="flex items-center justify-between gap-2 rounded-[11px] px-2 py-[5px] hover:bg-accent aria-selected:bg-accent [&>svg]:shrink-0 [&>img]:shrink-0 [&>button]:shrink-0"
            role="option" aria-selected={index === position}
            aria-keyshortcuts={option.folder ? "ArrowRight" : undefined}
            aria-description={option.folder ? `${option.title ?? option.path}. Press Right Arrow to browse this folder.` : option.title ?? (option.path || undefined)}
            onPointerMove={event => { if (event.pointerType === "mouse") setActive(key) }} onClick={() => insert(option)}>
            {option.icon}
            <span className="grid min-w-0 flex-1">
              <span className="flex min-w-0 items-baseline gap-2">
                <span className="min-w-0 truncate">{option.label}</span>
                {(option.hint || option.author) && <small className="truncate text-[length:11px] text-muted-foreground">{option.hint ?? option.author}</small>}
              </span>
              {!mention && option.detail && <small className="truncate text-[length:11px] text-muted-foreground">{option.detail}</small>}
              {(option.change || option.path.includes("/")) && <small className="truncate text-[length:11px] text-muted-foreground">
                {[option.change, option.path.slice(0, Math.max(0, option.path.lastIndexOf("/")))].filter(Boolean).join(" · ")}
              </small>}
            </span>
            {mention && <small className="min-w-0 max-w-[45%] truncate text-[length:11px] text-muted-foreground" title={option.title ?? option.detail}>{option.detail}</small>}
            {option.folder && <IconButton label={`Browse ${option.label}`} title={`Browse ${option.label} (→)`} size="icon-xs" tabIndex={-1}
              onClick={event => { event.stopPropagation(); enterFolder(option.folder!) }}><Icon icon={ArrowRight01Icon} /></IconButton>}
          </div>
          }
          if (!slash) return options.map(renderOption)
          const groups: { label: string; items: { option: Option; position: number }[] }[] = []
          for (let position = 0; position < options.length; position++) {
            const option = options[position]
            const label = option.group ?? ""
            const current = groups.at(-1)
            if (current && current.label === label) current.items.push({ option, position })
            else groups.push({ label, items: [{ option, position }] })
          }
          return groups.map((group, groupIndex) => <div key={group.label || groupIndex} role="group" aria-labelledby={group.label ? `${id}-group-${groupIndex}` : undefined}>
            {group.label && <div id={`${id}-group-${groupIndex}`} className={`px-2 pb-0.5 text-[length:11px] font-medium text-muted-foreground ${groupIndex === 0 ? "pt-1" : "pt-2"}`}>{group.label}</div>}
            {group.items.map(({ option, position }) => renderOption(option, position))}
          </div>)
        })()}
      </div>
      {browsing && Boolean(result?.errors) && <p className="px-2 py-[5px] text-[length:11px] text-muted-foreground" role="status">{within ? "Couldn’t open this folder." : "Some folders couldn’t be searched."}</p>}
      {showDevices && listing?.error && <p className="px-2 py-[5px] text-[length:11px] text-muted-foreground" role="status">Couldn’t load devices. Close and reopen mentions to retry.</p>}
      {wantScratchpads && scratchpadList?.error && <p className="px-2 py-[5px] text-[length:11px] text-muted-foreground" role="status">Couldn’t load scratchpads. Close and reopen mentions to retry.</p>}
      {wantSkills && skillList?.error && <p className="px-2 py-[5px] text-[length:11px] text-muted-foreground" role="status">Couldn’t load skills. Close and reopen the list to retry.</p>}
      {!options.length && !(within && result?.errors) && !(showDevices && listing?.error) && !(wantScratchpads && scratchpadList?.error) && !(wantSkills && skillList?.error) && <p className="px-2 py-[5px] text-[length:11px] text-muted-foreground" role="status">
        {loading ? (slash ? "Loading…" : "Searching…") : switchReasoningTrigger ? "No matching reasoning levels" : modelTrigger || switchModelTrigger ? "No matching models" : deviceTrigger ? "No matching computers" : slash ? "No matching commands" : "No visible files or folders"}
      </p>}
    </div>}
    <PromptEditor {...props} skillNames={skillNames} field={field} nextCaret={nextCaret} value={value} change={change} track={track}
      onSelection={range => { selection.current = { ...range, value } }}
      computerName={id => listing?.entries?.find(device => device.id === id)?.name ?? computerName?.(id)}
      onBlur={event => { if (!menu.current?.contains(event.relatedTarget)) track() }}
      aria-controls={menuOpen ? id : undefined}
      aria-activedescendant={menuOpen && activeOptionKey ? optionId(id, activeOptionKey) : undefined}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
        if (menuOpen && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
          const arrow = composerArrow(event.key, event.code)
          const folder = options[index]?.folder
          if (arrow === "ArrowRight" && folder) {
            event.preventDefault()
            enterFolder(folder)
            return
          }
          if (arrow === "ArrowLeft" && (within || choosingEffort)) {
            event.preventDefault()
            if (choosingEffort) { setEffortPicker(undefined); setActive(choosingEffort.id) }
            else leaveFolder()
            return
          }
          if (arrow === "ArrowUp" || arrow === "ArrowDown") {
            event.preventDefault()
            if (index >= 0) {
              const next = (index + (arrow === "ArrowDown" ? 1 : -1) + options.length) % options.length
              const nextKey = optionKey(options[next])
              setActive(nextKey)
              document.getElementById(optionId(id, nextKey))?.scrollIntoView({ block: "nearest" })
            }
            return
          }
          if (event.key === "Escape" || ((event.key === "Enter" || event.key === "Tab") && index >= 0)) {
            event.preventDefault()
            if (event.key === "Escape") {
              if (choosingEffort && caret !== undefined) {
                const start = caret - (modelTrigger?.[1].length ?? 0) - 1
                setEffortPicker(undefined)
                insertToken((modelQuery?.after ? "" : " ") + "@model:" + choosingEffort.id, start, value.slice(caret))
              } else { setDismissedAt(triggerStart ?? null); setNavigation(undefined); setEffortPicker(undefined) }
            } else insert(options[index])
            return
          }
        }
        onKeyDown?.(event)
      }} />
  </>
}
