import { Add01Icon } from "@hugeicons/core-free-icons"
import { DropdownMenu } from "radix-ui"
import { DeviceIcon } from "@/components/DeviceIcon"
import { IconButton } from "@/components/IconButton"
import { Icon } from "@/components/ui/icon"
import { projectName } from "@/features/Sessions"
import type { FileRoot } from "@/features/Sessions/workspaceState"
import { fileRootKey } from "@/features/Workbench/projectRoots"
import type { WorkspaceAccess } from "@/shared/hosts"

export type TerminalSource = { root: FileRoot; computer: string; directory: string; access: WorkspaceAccess }
export type TerminalSourceOption = { root: FileRoot; computer: string; source?: TerminalSource }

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
      <DropdownMenu.Content className="workspace-menu computer-menu" data-slot="workspace-menu" align="start" sideOffset={5}>
        {options.map(({ root, computer, source }) => <DropdownMenu.Item key={fileRootKey(root)} disabled={!source}
          textValue={`${projectName(root.directory)} on ${computer}`} onSelect={() => { if (source) open(source) }} title={root.directory}>
          <DeviceIcon kind={root.computerId === "local" ? "computer" : "server"} />
          <span className="min-w-0">
            <span className="block truncate">{projectName(root.directory)} · {computer}</span>
            <span className="block truncate text-xs text-muted-foreground">{source ? root.directory : `${root.directory} · Unavailable`}</span>
          </span>
        </DropdownMenu.Item>)}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
}
