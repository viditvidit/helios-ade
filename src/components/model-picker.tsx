import { ArrowDown01Icon } from "@hugeicons/core-free-icons"
import { Popover } from "radix-ui"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Icon } from "@/components/ui/icon"
import type { Model } from "@/shared/runner"

type Props = {
  models: readonly Model[]
  model?: string
  disabled: boolean
  choose: (model?: string) => void
  label?: string
  inline?: boolean
}

export function ModelPicker({ models, model, disabled, choose, label = "Model", inline = false }: Props) {
  const [open, setOpen] = useState(false)
  const [provider, setProvider] = useState<string>()
  const selected = models.find((item) => item.id === model)
  const providers = [...new Set(models.map((item) => item.provider ?? "Other"))]
  const activeProvider = provider && providers.includes(provider) ? provider : selected?.provider ?? providers[0]
  const visible = providers.length > 1 ? models.filter((item) => (item.provider ?? "Other") === activeProvider) : models

  function select(id?: string) {
    choose(id)
    setOpen(false)
  }

  return <Popover.Root open={open} onOpenChange={(next) => {
    if (next) setProvider(selected?.provider ?? providers[0])
    setOpen(next)
  }}>
    <Popover.Trigger asChild>
      <Button type="button" variant={inline ? "ghost" : "outline"} size="sm" className={inline ? "composer-select" : "min-w-0"} disabled={disabled || !models.length}>
        <span className="truncate">{selected?.name ?? (!model && models.length ? "Runner default" : label)}</span><Icon icon={ArrowDown01Icon} data-icon="inline-end" />
      </Button>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content side="top" align="start" sideOffset={8} collisionPadding={12} aria-label="Choose a model"
        className={`z-50 flex ${providers.length > 1 ? "w-[min(23rem,calc(100vw-1.5rem))]" : "w-[min(16rem,calc(100vw-1.5rem))]"} overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-lg outline-none`}>
        {providers.length > 1 && <nav aria-label="Providers" className="max-h-60 w-28 shrink-0 overflow-y-auto border-r p-1">
          {providers.map((name) => <button type="button" key={name} aria-pressed={name === activeProvider}
            onClick={() => setProvider(name)} className="w-full truncate rounded-lg px-3 py-2 text-left text-sm text-muted-foreground hover:bg-muted hover:text-foreground aria-pressed:bg-muted aria-pressed:text-foreground">
            {name}
          </button>)}
        </nav>}
        <Command className="min-w-0 rounded-none p-1">
          <CommandInput placeholder="Search models…" aria-label="Search models" />
          <CommandList className="max-h-48">
            <CommandEmpty>No matching models.</CommandEmpty>
            <CommandGroup>
              <CommandItem value="runner default" data-checked={!model} onSelect={() => select()}>Runner default</CommandItem>
              {visible.map((item) => <CommandItem value={item.id} keywords={[item.name, item.provider ?? ""]} key={item.id} data-checked={model === item.id} onSelect={() => select(item.id)}>
                <span className="flex-1 truncate">{item.name}</span>
              </CommandItem>)}
            </CommandGroup>
          </CommandList>
        </Command>
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
}
