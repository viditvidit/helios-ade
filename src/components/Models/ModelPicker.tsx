import { ArrowDown01Icon, Cancel01Icon, FlashIcon, ReloadIcon } from "@hugeicons/core-free-icons"
import { Popover } from "radix-ui"
import type { UsageSource } from "@/shared/usage"
import { useState, useSyncExternalStore } from "react"
import { AgentIcon } from "../AgentIcon"
import { Button } from "@/components/ui/button"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Icon } from "@/components/ui/icon"
import { effortLabel, ReasoningEffortSlider } from "./ReasoningEffortSlider"
import { accountDevice } from "@/shared/devices"
import { resolveReasoningEffort, type Model } from "@/shared/runner"

const agents = { codex: "Codex", claude: "Claude Code", cursor: "Cursor", antigravity: "Antigravity", acp: "ACP" } as const
type Agent = keyof typeof agents
const providers = Object.keys(agents) as Agent[]

function modelAccount(model: Model) {
  return model.id.includes("/") ? model.id.split("/", 1)[0] : ""
}

const noSubscription = () => () => {}
const noSnapshot = () => undefined

export type ComparePickerProps = {
  models: readonly Model[]
  selected: readonly string[]
  active: boolean
  onToggle: (active: boolean) => void
  onChange: (modelIds: string[]) => void
  computerName?: (computerId: string) => string | undefined
}

type Props = {
  usage?: UsageSource
  models: readonly Model[]
  model?: string
  disabled?: boolean
  choose: (model?: string) => void
  label?: string
  inheritLabel?: string
  computerName?: string
  inline?: boolean
  expanded?: boolean
  onExpandedChange?: (open: boolean) => void
  effort?: { preferred?: string; choose: (effort?: string) => void }
  fast?: boolean
  onAgentSettings?: () => void
  onRefresh?: (accountId?: string) => Promise<void>
  /** Shows only the provider icon on the trigger; the chosen name stays in its accessible label. */
  iconOnly?: boolean
  compare?: ComparePickerProps
}

export function ModelPicker({ usage, models, model, disabled, choose, label = "Model", inheritLabel = "Inherit default", inline = false, computerName, effort, fast, onAgentSettings, onRefresh, expanded, onExpandedChange, iconOnly = false, compare }: Props) {
  const [localOpen, setLocalOpen] = useState(false)
  const open = expanded ?? localOpen
  const setOpen = onExpandedChange ?? setLocalOpen
  const [accountTab, setAccountTab] = useState<string>()
  const [refreshing, setRefreshing] = useState(false)
  const [refreshError, setRefreshError] = useState("")
  const usageAccounts = useSyncExternalStore(usage?.subscribe ?? noSubscription, usage?.getSnapshot ?? noSnapshot)?.accounts
  const identities = new Map(usageAccounts?.map(account => [account.id, account.accountKey]))
  const comparing = Boolean(compare?.active)
  const pool = comparing ? compare!.models : models
  const selected = models.find((item) => item.id === model)
  const compareSelected = comparing ? compare!.selected.flatMap(id => {
    const found = compare!.models.find(item => item.id === id)
    return found ? [found] : []
  }) : []
  const effectiveEffort = effort && resolveReasoningEffort(selected, effort.preferred)
  const reasoning = !comparing && effort && (effectiveEffort || selected?.reasoningEfforts?.length) ? effortLabel(effectiveEffort, selected?.reasoningEffortLabels) : undefined
  const tabs = providers.flatMap(agent => {
    const accounts = new Map<string, Model[]>()
    for (const item of pool) {
      if ((item.providerKind ?? "codex") !== agent) continue
      const account = modelAccount(item)
      // In Compare mode, keep accounts on distinct computers separate so users can compare across devices.
      const key = comparing ? account : (identities.get(account) ?? account)
      const entries = accounts.get(key)
      if (!entries) accounts.set(key, [item])
      else {
        const nativeId = item.id.slice(account.length)
        const match = entries.findIndex(entry => entry.id.slice(modelAccount(entry).length) === nativeId)
        if (match < 0) entries.push(item)
        else if (selected && account === modelAccount(selected)) entries[match] = item
      }
    }
    return Array.from(accounts, ([id, entries]) => {
      const sample = entries.find(item => item.id === model) ?? entries[0]
      const hostId = accountDevice(modelAccount(sample))?.hostId ?? "local"
      const hostLabel = comparing && hostId !== "local" ? compare?.computerName?.(hostId) ?? hostId : undefined
      const baseName = sample.provider ?? agents[agent]
      const name = hostLabel && !baseName.startsWith(`${hostLabel} · `) ? `${hostLabel} · ${baseName}` : baseName
      return { key: `${agent}/${id}`, agent, name, multiple: accounts.size > 1, models: entries }
    })
  })
  const selectedTab = tabs.find(tab => tab.models.some(item => comparing ? compare!.selected.includes(item.id) : item.id === model))
  const defaultTab = selectedTab ?? tabs.find(tab => tab.models.includes(pool[0])) ?? tabs[0]
  const activeTab = tabs.find(tab => tab.key === accountTab) ?? defaultTab
  const selectedAgent = selected?.providerKind ?? "codex"
  const showAccount = selectedAgent === "acp" || Boolean(selectedTab?.multiple)
  const prefix = computerName ? `${computerName} · ` : undefined
  const accountLabel = prefix && selectedTab?.name.startsWith(prefix) ? selectedTab.name.slice(prefix.length) : selectedTab?.name
  const selectionLabel = comparing
    ? (compareSelected.length ? `Compare · ${compareSelected.length}` : "Compare")
    : showAccount && selected && selectedTab
      ? `${accountLabel} · ${selected.name}`
      : selected?.name ?? label
  const accessibleLabel = comparing
    ? `Compare ${compareSelected.length} models${compareSelected.length ? `: ${compareSelected.map(item => item.name).join(", ")}` : ""}`
    : selected
      ? [showAccount ? accountLabel : undefined, agents[selectedAgent], selected.name, reasoning && `reasoning effort ${reasoning}`].filter(Boolean).join(", ")
      : label
  const fastIcon = !comparing && fast && <><Icon icon={FlashIcon} className="shrink-0" /><span className="sr-only">Fast</span></>

  function select(id?: string) {
    if (comparing && compare) {
      if (!id) return
      const exists = compare.selected.includes(id)
      if (exists) compare.onChange(compare.selected.filter(entry => entry !== id))
      else if (compare.selected.length < 4) compare.onChange([...compare.selected, id])
      return
    }
    choose(id)
    if (!effort) setOpen(false)
  }

  async function refreshModels(accountIds?: string[]) {
    if (!onRefresh || refreshing) return
    setRefreshing(true)
    setRefreshError("")
    try {
      await onRefresh(accountIds?.length === 1 ? accountIds[0] : undefined)
    } catch (error) {
      setRefreshError(error instanceof Error ? error.message : String(error))
    } finally {
      setRefreshing(false)
    }
  }

  return <Popover.Root open={open && !disabled} onOpenChange={(next) => {
    if (next) { setAccountTab(defaultTab?.key); setRefreshError("") }
    setOpen(next)
  }}>
    <Popover.Trigger asChild>
      <Button data-workspace-picker={inline ? "model" : undefined} type="button" variant={inline ? "ghost" : "outline"} size="sm" className={inline ? "min-w-0 shrink rounded-full border-transparent bg-transparent px-1.5 font-normal hover:enabled:bg-secondary data-[state=open]:enabled:bg-secondary disabled:bg-transparent disabled:text-muted-foreground" : "min-w-0"} disabled={disabled} aria-label={accessibleLabel} title={comparing || showAccount || iconOnly ? selectionLabel : undefined}>
        {comparing ? (compareSelected.length > 0 && <span className="flex shrink-0 items-center -space-x-1">
          {compareSelected.slice(0, 4).map(item => <AgentIcon key={item.id} agent={item.providerKind ?? "codex"} identity={item.agentId ?? item.provider} compact size={15} />)}
        </span>) : (selected && <AgentIcon agent={selectedAgent} identity={selected.agentId ?? accountLabel} fallback={iconOnly ? "ACP" : undefined} compact size={16} />)}
        {fastIcon}{!iconOnly && <span className={`truncate ${inline ? "@max-[24rem]/composer:hidden" : ""}`}>{selectionLabel}</span>}
        {!iconOnly && reasoning && <span className={`shrink-0 text-xs text-muted-foreground ${inline ? "@max-[24rem]/composer:hidden" : ""}`}>{reasoning}</span>}
        <Icon icon={ArrowDown01Icon} data-icon="inline-end" />
      </Button>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content side="top" align={inline ? "end" : "start"} sideOffset={8} collisionPadding={12} aria-label={comparing ? "Choose 2 to 4 models to compare" : "Choose a model"}
        className="z-50 flex w-[19.5rem] max-w-[calc(100vw-1.5rem)] max-h-(--radix-popover-content-available-height) flex-col overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-lg outline-none">
        <div className="min-h-0 overflow-y-auto overscroll-contain">
          {compare && <div className="flex items-center justify-between gap-2 border-b border-border/30 px-2 py-1.5" role="group" aria-label="Model selection mode">
            <div className="inline-flex rounded-md bg-muted/70 p-0.5 text-xs">
              <button type="button" aria-pressed={!comparing} onClick={() => compare.onToggle(false)}
                className="rounded px-2 py-0.5 font-medium text-muted-foreground transition-colors aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-xs">Single</button>
              <button type="button" aria-pressed={comparing} onClick={() => compare.onToggle(true)}
                className="rounded px-2 py-0.5 font-medium text-muted-foreground transition-colors aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-xs">Compare</button>
            </div>
            {comparing && <span className="text-xs text-muted-foreground">{compareSelected.length}/4 selected</span>}
          </div>}
          <Command className="h-auto min-w-0 rounded-none p-1">
            <CommandInput placeholder="Search models…" aria-label="Search models" />
            {tabs.length > 1 && <nav aria-label="Agent accounts" className="no-scrollbar flex items-start justify-center-safe gap-1 overflow-x-auto overscroll-contain px-1.5 pt-2 pb-1">
              {tabs.map(tab => {
                const name = tab.multiple ? `${tab.name} (${agents[tab.agent]})` : tab.name
                const tabSelectedCount = comparing ? tab.models.filter(item => compare!.selected.includes(item.id)).length : 0
                return <button type="button" key={tab.key} aria-pressed={tab.key === activeTab?.key} aria-label={name} title={name}
                  onClick={() => setAccountTab(tab.key)}
                  className="relative flex min-w-8 shrink-0 flex-col items-center justify-start gap-0.5 rounded-md px-1.5 py-1 text-muted-foreground opacity-55 hover:opacity-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-pressed:bg-accent aria-pressed:text-foreground aria-pressed:opacity-100">
                  <AgentIcon agent={tab.agent} identity={tab.models[0]?.agentId ?? tab.name} fallback={tab.multiple ? undefined : "ACP"} compact size={18} />
                  {tabSelectedCount > 0 && <span className="absolute top-0 end-0 flex size-3.5 items-center justify-center rounded-full bg-primary text-[9px] font-medium text-primary-foreground">{tabSelectedCount}</span>}
                  {tab.multiple && <span className="max-w-12 truncate text-[10px]/[12px] font-medium">{tab.name}</span>}
                </button>
              })}
            </nav>}
            <CommandList className="max-h-48 overscroll-contain">
              <CommandEmpty>{activeTab ? "No matching models." : "No connected agents on this computer."}</CommandEmpty>
              {!inline && !comparing && <CommandGroup><CommandItem value={inheritLabel} data-checked={!model} onSelect={() => select()}>{inheritLabel}</CommandItem></CommandGroup>}
              {activeTab && activeTab.models.length > 0 && <CommandGroup key={activeTab.key} heading={onRefresh ? <span className="flex items-center justify-between gap-2">
                <span className="truncate">{activeTab.name}</span>
                <button type="button" disabled={refreshing} aria-label={`Refresh ${activeTab.name} models`} title={`Refresh ${activeTab.name} models`}
                  onClick={() => void refreshModels([...new Set(activeTab.models.map(modelAccount).filter(Boolean))])}
                  className="inline-flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50">
                  <Icon icon={ReloadIcon} size={13} className={refreshing ? "animate-spin" : undefined} />
                </button>
              </span> : activeTab.name}>
                {activeTab.models.map(item => {
                  const checked = comparing ? compare!.selected.includes(item.id) : model === item.id
                  const limitReached = comparing && !checked && compare!.selected.length >= 4
                  return <CommandItem value={item.id} keywords={[item.name, activeTab.name]} key={item.id} data-checked={checked} disabled={limitReached} onSelect={() => select(item.id)}>
                    {!comparing && checked && fastIcon}<span className="flex-1 truncate">{item.name}</span>
                  </CommandItem>
                })}
              </CommandGroup>}
            </CommandList>
          </Command>
          {refreshError && <p role="alert" className="wrap-anywhere border-t border-border/30 px-2.5 py-1.5 text-xs text-destructive">{refreshError}</p>}
          {comparing && compare && <div className="border-t border-border/30 px-2 py-1.5">
            {compareSelected.length > 0 ? <div className="flex flex-wrap gap-1">
              {compareSelected.map(item => <span key={item.id} className="inline-flex max-w-full items-center gap-1 rounded-md border border-border/30 bg-muted/50 px-1.5 py-0.5 text-[11px]">
                <AgentIcon agent={item.providerKind ?? "codex"} identity={item.agentId ?? item.provider} compact size={12} />
                <span className="truncate">{item.name}</span>
                <button type="button" aria-label={`Remove ${item.name}`} className="text-muted-foreground hover:text-foreground" onClick={() => compare.onChange(compare.selected.filter(entry => entry !== item.id))}>
                  <Icon icon={Cancel01Icon} size={11} />
                </button>
              </span>)}
            </div> : null}
            <p className="mt-1 text-[11px] text-muted-foreground">
              {compareSelected.length < 2 ? "Pick 2–4 models across any computer or account." : "Each write-capable model runs in its own Git worktree."}
            </p>
          </div>}
          {!tabs.length && (onAgentSettings || onRefresh) && <div className="flex items-center gap-1.5 p-2">
            {onAgentSettings && <Button type="button" variant="ghost" size="sm" onClick={() => { setOpen(false); onAgentSettings() }}>Open Agent Settings</Button>}
            {onRefresh && <Button type="button" variant="ghost" size="sm" disabled={refreshing} onClick={() => void refreshModels()}>
              <Icon icon={ReloadIcon} className={refreshing ? "animate-spin" : undefined} />Refresh
            </Button>}
          </div>}
          {!comparing && effort && selected && <ReasoningEffortSlider model={selected} {...effort} />}
        </div>
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
}
