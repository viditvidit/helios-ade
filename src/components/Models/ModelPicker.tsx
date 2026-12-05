import { ArrowDown01Icon, FlashIcon } from "@hugeicons/core-free-icons"
import { Popover } from "radix-ui"
import type { UsageSource } from "@/shared/usage"
import { useState, useSyncExternalStore } from "react"
import { AgentIcon } from "../AgentIcon"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Icon } from "@/components/ui/icon"
import { effortLabel, ReasoningEffortSlider } from "./ReasoningEffortSlider"
import { resolveReasoningEffort, type Model } from "@/shared/runner"

const agents = { codex: "Codex", claude: "Claude Code", cursor: "Cursor", antigravity: "Antigravity", acp: "ACP" } as const
type Agent = keyof typeof agents
const providers = Object.keys(agents) as Agent[]

function modelAccount(model: Model) {
  return model.id.includes("/") ? model.id.split("/", 1)[0] : ""
}

const noSubscription = () => () => {}
const noSnapshot = () => undefined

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
  /** Shows only the provider icon on the trigger; the chosen name stays in its accessible label. */
  iconOnly?: boolean
}

export function ModelPicker({ usage, models, model, disabled, choose, label = "Model", inheritLabel = "Inherit default", inline = false, computerName, effort, fast, onAgentSettings, expanded, onExpandedChange, iconOnly = false }: Props) {
  const [localOpen, setLocalOpen] = useState(false)
  const open = expanded ?? localOpen
  const setOpen = onExpandedChange ?? setLocalOpen
  const [accountTab, setAccountTab] = useState<string>()
  const usageAccounts = useSyncExternalStore(usage?.subscribe ?? noSubscription, usage?.getSnapshot ?? noSnapshot)?.accounts
  const identities = new Map(usageAccounts?.map(account => [account.id, account.accountKey]))
  const selected = models.find((item) => item.id === model)
  const effectiveEffort = effort && resolveReasoningEffort(selected, effort.preferred)
  const reasoning = effort && (effectiveEffort || selected?.reasoningEfforts?.length) ? effortLabel(effectiveEffort, selected?.reasoningEffortLabels) : undefined
  const tabs = providers.flatMap(agent => {
    const accounts = new Map<string, Model[]>()
    for (const item of models) {
      if ((item.providerKind ?? "codex") !== agent) continue
      const account = modelAccount(item)
      const key = identities.get(account) ?? account
      const entries = accounts.get(key)
      if (!entries) accounts.set(key, [item])
      else {
        const nativeId = item.id.slice(account.length)
        const match = entries.findIndex(entry => entry.id.slice(modelAccount(entry).length) === nativeId)
        if (match < 0) entries.push(item)
        else if (selected && account === modelAccount(selected)) entries[match] = item
      }
    }
    if (!accounts.size) return [{ key: agent, agent, name: agents[agent], multiple: false, models: [] as Model[] }]
    return Array.from(accounts, ([id, entries]) => ({
      key: `${agent}/${id}`, agent, name: (entries.find(item => item.id === model) ?? entries[0]).provider ?? agents[agent], multiple: accounts.size > 1, models: entries,
    }))
  })
  const selectedTab = tabs.find(tab => tab.models.some(item => item.id === model))
  const defaultTab = selectedTab ?? tabs.find(tab => tab.models.includes(models[0])) ?? tabs[0]
  const activeTab = tabs.find(tab => tab.key === accountTab) ?? defaultTab
  const selectedAgent = selected?.providerKind ?? "codex"
  const showAccount = selectedAgent === "acp" || Boolean(selectedTab?.multiple)
  const prefix = computerName ? `${computerName} · ` : undefined
  const accountLabel = prefix && selectedTab?.name.startsWith(prefix) ? selectedTab.name.slice(prefix.length) : selectedTab?.name
  const selectionLabel = showAccount && selected && selectedTab
    ? `${accountLabel} · ${selected.name}`
    : selected?.name ?? label
  const accessibleLabel = selected
    ? [showAccount ? accountLabel : undefined, agents[selectedAgent], selected.name, reasoning && `reasoning effort ${reasoning}`].filter(Boolean).join(", ")
    : label
  const fastIcon = fast && <><Icon icon={FlashIcon} className="shrink-0" /><span className="sr-only">Fast</span></>

  function select(id?: string) {
    choose(id)
    if (!effort) setOpen(false)
  }

  return <Popover.Root open={open && !disabled} onOpenChange={(next) => {
    if (next) setAccountTab(defaultTab.key)
    setOpen(next)
  }}>
    <Popover.Trigger asChild>
      <Button data-workspace-picker={inline ? "model" : undefined} type="button" variant={inline ? "ghost" : "outline"} size="sm" className={inline ? "min-w-0 shrink rounded-full border-transparent bg-transparent px-1.5 font-normal hover:enabled:bg-secondary data-[state=open]:enabled:bg-secondary disabled:bg-transparent disabled:text-muted-foreground" : "min-w-0"} disabled={disabled} aria-label={accessibleLabel} title={showAccount || iconOnly ? selectionLabel : undefined}>
        {selected && <AgentIcon agent={selectedAgent} identity={selected.agentId ?? accountLabel} fallback={iconOnly ? "ACP" : undefined} compact size={16} />}{fastIcon}{!iconOnly && <span className={`truncate ${inline ? "@max-[24rem]/composer:hidden" : ""}`}>{selectionLabel}</span>}
        {!iconOnly && reasoning && <span className={`shrink-0 text-xs text-muted-foreground ${inline ? "@max-[24rem]/composer:hidden" : ""}`}>{reasoning}</span>}
        <Icon icon={ArrowDown01Icon} data-icon="inline-end" />
      </Button>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content side="top" align={inline ? "end" : "start"} sideOffset={8} collisionPadding={12} aria-label="Choose a model"
        className="z-50 grid w-[23rem] max-w-[calc(100vw-1.5rem)] grid-cols-[3.5rem_minmax(0,1fr)] max-h-(--radix-popover-content-available-height) overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-lg outline-none">
        <nav aria-label="Agent accounts" className="flex min-h-0 flex-col items-center justify-center-safe gap-1 overflow-y-auto overscroll-contain border-r bg-muted/45 p-1">
          {tabs.map(tab => {
            const name = tab.multiple ? `${tab.name} (${agents[tab.agent]})` : tab.name
            return <button type="button" key={tab.key} aria-pressed={tab.key === activeTab.key} aria-label={name} title={name}
              onClick={() => setAccountTab(tab.key)} className="flex min-h-9 w-full shrink-0 flex-col items-center justify-center gap-0.5 rounded-md py-1 hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-pressed:bg-accent">
              <AgentIcon agent={tab.agent} identity={tab.models[0]?.agentId ?? tab.name} fallback={tab.multiple ? undefined : "ACP"} compact />
              {tab.multiple && <Badge className="max-w-full min-h-0 px-1.5 py-0 text-[10px]/[14px]">
                <span className="truncate">{tab.name}</span>
              </Badge>}
            </button>
          })}
        </nav>
        <div className="min-h-0 overflow-y-auto overscroll-contain">
          <Command className="h-auto min-w-0 rounded-none p-1">
            <CommandInput placeholder="Search models…" aria-label="Search models" />
            <CommandList className="max-h-48 overscroll-contain">
              <CommandEmpty>{activeTab.models.length ? "No matching models." : `No ${agents[activeTab.agent]} models on this computer.`}</CommandEmpty>
              {!inline && <CommandGroup><CommandItem value={inheritLabel} data-checked={!model} onSelect={() => select()}>{inheritLabel}</CommandItem></CommandGroup>}
              {activeTab.models.length > 0 && <CommandGroup key={activeTab.key} heading={activeTab.name}>
                {activeTab.models.map(item =>
                  <CommandItem value={item.id} keywords={[item.name, activeTab.name]} key={item.id} data-checked={model === item.id} onSelect={() => select(item.id)}>
                    {model === item.id && fastIcon}<span className="flex-1 truncate">{item.name}</span>
                  </CommandItem>)}
              </CommandGroup>}
            </CommandList>
          </Command>
          {onAgentSettings && !activeTab.models.length && <Button type="button" variant="ghost" size="sm" className="m-2" onClick={() => { setOpen(false); onAgentSettings() }}>Open Agent Settings</Button>}
          {effort && selected && <ReasoningEffortSlider model={selected} {...effort} />}
        </div>
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
}
