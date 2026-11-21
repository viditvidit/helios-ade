import { ArrowDown01Icon, FlashIcon } from "@hugeicons/core-free-icons"
import { Popover } from "radix-ui"
import { useState } from "react"
import { AgentIcon } from "./AgentIcon"
import { Button } from "@/components/ui/button"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Icon } from "@/components/ui/icon"
import { ReasoningEffortSlider } from "./ReasoningEffortSlider"
import type { Model } from "@/shared/runner"

const agents = { codex: "Codex", cursor: "Cursor", antigravity: "Antigravity" } as const
type Agent = keyof typeof agents

type Props = {
  models: readonly Model[]
  model?: string
  disabled: boolean
  choose: (model?: string) => void
  label?: string
  inline?: boolean
  effort?: { preferred?: string; choose: (effort?: string) => void }
  openPicker?: "model" | "reasoning"
  closePicker?: () => void
  fast?: boolean
  onAgentSettings?: () => void
}

export function ModelPicker({ models, model, disabled, choose, label = "Model", inline = false, effort, openPicker, closePicker, fast, onAgentSettings }: Props) {
  const [open, setOpen] = useState(false)
  const [provider, setProvider] = useState<Agent>()
  const selected = models.find((item) => item.id === model)
  const providers = Object.keys(agents) as Agent[]
  const activeProvider = provider ?? selected?.providerKind ?? models[0]?.providerKind ?? "codex"
  const visible = models.filter(item => (item.providerKind ?? "codex") === activeProvider)
  const accounts = [...new Set(visible.map(item => item.provider ?? agents[activeProvider]))]
  const fastIcon = fast && <><Icon icon={FlashIcon} className="shrink-0" /><span className="sr-only">Fast</span></>

  function select(id?: string) {
    choose(id)
    if (!effort) setOpen(false)
  }

  return <Popover.Root open={(open || Boolean(openPicker)) && !disabled} onOpenChange={(next) => {
    if (next) setProvider(selected?.providerKind ?? models[0]?.providerKind ?? "codex")
    else closePicker?.()
    setOpen(next)
  }}>
    <Popover.Trigger asChild>
      <Button type="button" variant={inline ? "ghost" : "outline"} size="sm" className={inline ? "composer-select" : "min-w-0"} disabled={disabled} aria-label={selected ? `${agents[selected.providerKind ?? "codex"]}, ${selected.name}` : label}>
        {selected && <AgentIcon agent={selected.providerKind ?? "codex"} compact size={16} />}{fastIcon}<span className="truncate">{selected?.name ?? label}</span><Icon icon={ArrowDown01Icon} data-icon="inline-end" />
      </Button>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content side="top" align="start" sideOffset={8} collisionPadding={12} aria-label="Choose a model"
        onOpenAutoFocus={event => {
          if (openPicker !== "reasoning") return
          const slider = event.currentTarget instanceof HTMLElement ? event.currentTarget.querySelector<HTMLElement>('[role="slider"]') : null
          if (slider) { event.preventDefault(); slider.focus() }
        }}
        className={`z-50 flex w-[min(23rem,calc(100vw-1.5rem))] max-h-(--radix-popover-content-available-height) flex-col overflow-y-auto overscroll-contain rounded-xl border bg-popover text-popover-foreground shadow-lg outline-none`}>
        <div className="flex">
          <nav aria-label="Providers" className="m-2 flex h-fit shrink-0 flex-col gap-1 rounded-lg border bg-muted/45 p-1">
            {providers.map(agent => <button type="button" key={agent} aria-pressed={agent === activeProvider} aria-label={agents[agent]} title={agents[agent]}
              onClick={() => setProvider(agent)} className="grid size-9 place-items-center rounded-md hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring aria-pressed:bg-accent">
              <AgentIcon agent={agent} compact />
            </button>)}
          </nav>
          <Command className="min-w-0 rounded-none p-1">
            <CommandInput placeholder="Search models…" aria-label="Search models" />
            <CommandList className="max-h-48 overscroll-contain">
              <CommandEmpty>{visible.length ? "No matching models." : `No ${agents[activeProvider]} models on this computer.`}</CommandEmpty>
              {!inline && <CommandGroup><CommandItem value="inherit default" data-checked={!model} onSelect={() => select()}>Inherit default</CommandItem></CommandGroup>}
              {accounts.map(account => <CommandGroup key={account} heading={account}>
                {visible.filter(item => (item.provider ?? agents[activeProvider]) === account).map(item =>
                  <CommandItem value={item.id} keywords={[item.name, account]} key={item.id} data-checked={model === item.id} onSelect={() => select(item.id)}>
                    {model === item.id && fastIcon}<span className="flex-1 truncate">{item.name}</span>
                  </CommandItem>)}
              </CommandGroup>)}
            </CommandList>
          </Command>
        </div>
        {onAgentSettings && !visible.length && <Button type="button" variant="ghost" size="sm" className="m-2 self-end" onClick={() => { setOpen(false); closePicker?.(); onAgentSettings() }}>Open Agent Settings</Button>}
        {effort && selected && <ReasoningEffortSlider model={selected} {...effort} />}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
}
