import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { Add01Icon } from "@hugeicons/core-free-icons"
import { DropdownMenu } from "radix-ui"
import { DeviceIcon } from "@/components/DeviceIcon"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { projectName } from "@/features/Sessions"
import type { FileRoot } from "@/features/Sessions"
import { fileRootKey } from "@/features/Workbench"
import type { WorkspaceAccess } from "@/shared/hosts"

export type TerminalSource = { root: FileRoot; computer: string; directory: string; access: WorkspaceAccess }
export type TerminalSourceOption = { root: FileRoot; computer: string; source?: TerminalSource }

function SourceLabel({ root, computer, source }: TerminalSourceOption) {
  return <>
    <DeviceIcon computerId={root.computerId} kind={root.computerId === "local" ? "computer" : "server"} />
    <span className="min-w-0">
      <span className="block truncate">{projectName(root.directory)} · {computer}</span>
      <span className="block truncate text-xs text-muted-foreground">{source ? root.directory : `${root.directory} · Unavailable`}</span>
    </span>
  </>
}

/** Lists every folder a terminal can open in, for a multi-folder project's empty dock. */
export function TerminalSourceChoices({ options, disabled, open }: {
  options: TerminalSourceOption[]; disabled: boolean; open: (source: TerminalSource) => void
}) {
  return <div role="group" aria-label="Open a terminal in" className="flex flex-col gap-1 px-2 py-1">
    <p className="px-2 text-xs text-muted-foreground">Open a terminal in</p>
    {options.map(option => <Button key={fileRootKey(option.root)} variant="ghost" className="h-auto justify-start gap-2 py-1.5 text-left font-normal"
      disabled={disabled || !option.source} title={option.root.directory} onClick={() => { if (option.source) open(option.source) }}>
      <SourceLabel {...option} />
    </Button>)}
  </div>
}

export function TerminalSourceMenu({ options, disabled, open }: {
  options: TerminalSourceOption[]; disabled: boolean; open: (source: TerminalSource) => void
}) {
  const available = options.some(option => option.source)
  const onlySource = options.length === 1 ? options[0].source : undefined
  const button = <IconButton label="New terminal tab" disabled={disabled || !available} onClick={onlySource ? () => open(onlySource) : undefined}>
    <Icon icon={Add01Icon} />
  </IconButton>
  if (options.length <= 1) return button

  return <DropdownMenu.Root modal={false}>
    <DropdownMenu.Trigger asChild>{button}</DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <WorkspaceMenu variant="computer" align="start" sideOffset={5}>
        {options.map(({ root, computer, source }) => <DropdownMenu.Item key={fileRootKey(root)} disabled={!source}
          textValue={`${projectName(root.directory)} on ${computer}`} onSelect={() => { if (source) open(source) }} title={root.directory}>
          <SourceLabel root={root} computer={computer} source={source} />
        </DropdownMenu.Item>)}
      </WorkspaceMenu>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
}
