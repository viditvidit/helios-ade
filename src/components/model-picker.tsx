import { ArrowDown01Icon, Tick02Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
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
  const selected = models.find((item) => item.id === model)

  function select(id?: string) {
    choose(id)
    setOpen(false)
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant={inline ? "ghost" : "outline"} size="sm" className={inline ? "composer-select" : "min-w-0"} disabled={disabled || !models.length}>
          <span className="truncate">{selected?.name ?? (!model && models.length ? "Runner default" : label)}</span><Icon icon={ArrowDown01Icon} data-icon="inline-end" />
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>Choose a model</DialogTitle>
          <DialogDescription>Select a model from the connected runner.</DialogDescription>
        </DialogHeader>
        <Command className="rounded-lg border">
          <CommandInput placeholder="Search models…" />
          <CommandList>
            <CommandEmpty>No matching models.</CommandEmpty>
            <CommandGroup>
              <CommandItem value="runner default" onSelect={() => select()}>Runner default{!model && <Icon icon={Tick02Icon} className="ml-auto" />}</CommandItem>
              {models.map((item) => <CommandItem value={item.id} keywords={[item.name, item.provider ?? ""]} key={item.id} onSelect={() => select(item.id)}>
                <span className="flex-1 truncate">{item.name}</span>{item.provider && <span className="text-muted-foreground">{item.provider}</span>}
                {model === item.id && <Icon icon={Tick02Icon} />}
              </CommandItem>)}
            </CommandGroup>
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}
