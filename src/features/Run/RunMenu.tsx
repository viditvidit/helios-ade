import { useState } from "react"
import { DropdownMenu } from "radix-ui"
import { PlayIcon } from "@hugeicons/core-free-icons"
import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { IconButton } from "@/components/IconButton"
import { Icon } from "@/components/ui/icon"
import { projectName, type FileRoot } from "@/features/Sessions"
import type { WorkspaceAccess } from "@/shared/hosts"
import { projectScripts, type ProjectScript } from "./projectScripts"

type Folder = { root: FileRoot; access: WorkspaceAccess }
type Loaded = { key: string; root: FileRoot; scripts?: ProjectScript[]; error?: string }

/** Lists the scripts the chat's folders declare and runs the chosen one in a terminal tab on its checkout. */
export function RunMenu({ folders, run, triggerClassName }: {
  folders: readonly Folder[]
  run: (root: FileRoot, script: ProjectScript) => void
  triggerClassName?: string
}) {
  const [loaded, setLoaded] = useState<Loaded[]>()
  // Read the manifests each time the menu opens, so edits to them show without a refresh control.
  function load() {
    const reads = folders.map(({ root }) => ({ key: root.computerId + "\0" + root.directory, root }))
    setLoaded(undefined)
    void Promise.all(folders.map(({ root, access }, index) => projectScripts(access, root.directory)
      .then(scripts => ({ ...reads[index], scripts }), (error: unknown) => ({ ...reads[index], error: String(error).replace(/^Error:\s*/, "") }))))
      .then(setLoaded)
  }
  const several = folders.length > 1
  return <DropdownMenu.Root modal={false} onOpenChange={open => { if (open) load() }}>
    <DropdownMenu.Trigger asChild>
      <IconButton className={triggerClassName} label="Run a project script" title="Run"><Icon icon={PlayIcon} size={16} /></IconButton>
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <WorkspaceMenu align="end" sideOffset={5} className="max-h-[min(28rem,var(--radix-dropdown-menu-content-available-height))] w-72 overflow-y-auto border-border/30 shadow-xl">
        <DropdownMenu.Label className="px-2.5 py-1 text-xs text-muted-foreground">Run</DropdownMenu.Label>
        {!loaded ? <p role="status" className="px-2.5 py-1.5 text-xs text-muted-foreground">Reading scripts…</p>
          : loaded.every(folder => !folder.scripts?.length && !folder.error) ? <p className="px-2.5 py-1.5 text-xs text-muted-foreground">No scripts found in package.json, Makefile, justfile, or other manifests.</p>
          : loaded.map(folder => <DropdownMenu.Group key={folder.key}>
            {several && <DropdownMenu.Label className="truncate px-2.5 pt-2 pb-0.5 text-[11px] font-medium text-muted-foreground" title={folder.root.directory}>{projectName(folder.root.directory)}</DropdownMenu.Label>}
            {folder.error && <p role="alert" className="px-2.5 py-1 text-xs text-destructive wrap-anywhere">{folder.error}</p>}
            {folder.scripts?.map(script => <DropdownMenu.Item key={script.source + script.name} textValue={script.name} onSelect={() => run(folder.root, script)}
              className="gap-2" title={`${script.command} · ${script.source}`}>
              <Icon icon={PlayIcon} size={12} className="shrink-0 text-muted-foreground" />
              <span className="shrink-0">{script.name}</span>
              <span className="min-w-0 flex-1 truncate text-end font-mono text-[11px] text-muted-foreground">{script.command}</span>
            </DropdownMenu.Item>)}
          </DropdownMenu.Group>)}
      </WorkspaceMenu>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
}
