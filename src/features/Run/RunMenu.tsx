import { useEffect, useId, useState } from "react"
import { DropdownMenu } from "radix-ui"
import { ArrowRight01Icon, PlayIcon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { projectName, type FileRoot } from "@/features/Sessions"
import { sameProjectFolder, type CustomProjectScript } from "@/shared/hub"
import type { ProjectScript } from "./projectScripts"
import { readScriptFolder, refreshScriptFolders, type ScriptDiscovery, type ScriptFolder } from "./scriptDiscovery"

type Rows = { inMenu?: boolean; rowClassName: string }

/** An expandable section in both layouts of the workspace shortcuts. */
export function RunMenu({ folders, custom, unavailable, run, inMenu, rowClassName }: Rows & {
  folders: readonly ScriptFolder[]
  custom?: CustomProjectScript[]
  unavailable?: string
  run: (root: FileRoot, script: ProjectScript) => void
}) {
  const [open, setOpen] = useState(false)
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{ scope: string; folders: ScriptDiscovery[] }>()
  const list = useId()
  const scope = JSON.stringify([revision, ...folders.map(({ root }) => root)])
  const loaded = result?.scope === scope ? result.folders : undefined
  useEffect(() => {
    if (!open || unavailable || !folders.length) return
    let current = true
    void Promise.all(folders.map(readScriptFolder)).then(discovered => {
      if (current) setResult({ scope, folders: discovered })
    })
    return () => { current = false }
  }, [folders, open, scope, unavailable])

  const toggle = () => setOpen(!open)
  const refresh = () => {
    refreshScriptFolders(folders)
    setRevision(value => value + 1)
  }
  const refreshLabel = loaded?.some(folder => folder.error) ? "Retry" : "Refresh scripts"
  const trigger = {
    className: `group ${rowClassName}`,
    "aria-expanded": open,
    "aria-controls": open ? list : undefined,
    children: <>
      <Icon icon={PlayIcon} size={16} />
      <span className="min-w-0 flex-1 truncate">Run Script</span>
      <Icon icon={ArrowRight01Icon} size={14} className="group-aria-expanded:rotate-90 motion-safe:transition-transform" />
    </>,
  }
  return <>
    {inMenu ? <DropdownMenu.Item {...trigger} onSelect={event => { event.preventDefault(); toggle() }} />
      : <button {...trigger} type="button" onClick={toggle} />}
    {open && <div id={list}>
      {unavailable ? <p role="status" className="px-2 py-1.5 text-xs text-muted-foreground">{unavailable}</p>
        : !loaded ? <p role="status" className="px-2 py-1.5 text-xs text-muted-foreground">Reading scripts…</p>
        : <>
          <ScriptRows loaded={loaded} custom={custom} inMenu={inMenu} rowClassName={rowClassName} run={run} />
          {inMenu ? <DropdownMenu.Item className={rowClassName} onSelect={event => { event.preventDefault(); refresh() }}>{refreshLabel}</DropdownMenu.Item>
            : <button type="button" className={rowClassName} onClick={refresh}>{refreshLabel}</button>}
        </>}
    </div>}
  </>
}

function ScriptRows({ loaded, custom, run, inMenu, rowClassName }: Rows & {
  loaded: ScriptDiscovery[]
  custom?: CustomProjectScript[]
  run: (root: FileRoot, script: ProjectScript) => void
}) {
  const available = loaded.map(folder => ({
    ...folder,
    custom: custom?.filter(script => sameProjectFolder(script.folder, { ...folder.root, hostId: folder.root.computerId })) ?? [],
  })).filter(folder => folder.scripts.length || folder.error || folder.custom.length)
  if (!available.length) return <p className="px-2 py-1.5 text-xs text-muted-foreground">No project scripts found.</p>

  return available.map(folder => <div key={folder.root.computerId + "\0" + folder.root.directory}>
    {loaded.length > 1 && <div className="truncate py-1 ps-5 text-xs text-muted-foreground" title={folder.root.directory}>{projectName(folder.root.directory)}</div>}
    {folder.error && <p role="alert" className="px-2 py-1 text-xs text-destructive wrap-anywhere">{folder.error}</p>}
    {[...folder.custom.map(script => ({ ...script, source: "Custom script" })), ...folder.scripts].map(script => {
      const key = "id" in script ? `custom:${script.id}` : script.source + ":" + script.name
      const subfolder = script.source.slice(0, Math.max(0, script.source.lastIndexOf("/")))
      const label = subfolder ? `${subfolder}/${script.name}` : script.name
      const start = () => run(folder.root, script)
      const item = {
        className: `${rowClassName} ps-5!`,
        title: `${script.command} · ${script.source}`,
        "aria-label": `Run ${label}`,
        children: <>
          <Icon icon={PlayIcon} size={12} />
          <span className="min-w-0 truncate">{label}</span>
          <span className="min-w-0 flex-1 truncate text-end font-mono text-[11px] text-muted-foreground">{script.command}</span>
        </>,
      }
      return inMenu ? <DropdownMenu.Item key={key} {...item} textValue={label} onSelect={start} />
        : <button key={key} {...item} type="button" onClick={start} />
    })}
  </div>)
}
