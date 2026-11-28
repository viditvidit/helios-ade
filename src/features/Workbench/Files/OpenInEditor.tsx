import { ArrowDown01Icon, Folder01Icon, SourceCodeIcon, Tick02Icon } from "@hugeicons/core-free-icons"
import { CursorDark, CursorLight, IntelliJIDEA, JetBrainsPyCharm, JetBrainsWebStorm, VisualStudioCode, ZedDark, ZedLight } from "@ridemountainpig/svgl-react"
import { DropdownMenu } from "radix-ui"
import { useEffect, useState, type ComponentType, type SVGProps } from "react"
import { AgentIcon } from "@/components/AgentIcon"
import { IconButton } from "@/components/IconButton"
import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { useWorkspaceAccess } from "@/features/Hub"
import { usePreferences } from "@/shared/PreferencesProvider"
import { canOpenRemotely, editors, installedEditors, openInEditor, preferredEditor, rememberEditor, type Editor, type EditorId } from "./editorLaunch"

const logos: Partial<Record<EditorId, [ComponentType<SVGProps<SVGSVGElement>>, ComponentType<SVGProps<SVGSVGElement>>?]>> = {
  cursor: [CursorLight, CursorDark], vscode: [VisualStudioCode], zed: [ZedLight, ZedDark],
  idea: [IntelliJIDEA], pycharm: [JetBrainsPyCharm], webstorm: [JetBrainsWebStorm],
}

export function EditorLogo({ editor }: { editor: Editor }) {
  const { dark } = usePreferences()
  if (editor.id === "antigravity") return <AgentIcon agent="antigravity" size={14} />
  if (editor.id === "finder") return <Icon icon={Folder01Icon} size={14} />
  const [light, darkLogo] = logos[editor.id] ?? []
  const Logo = (dark && darkLogo) || light
  return Logo ? <Logo className="size-3.5 shrink-0" width={14} height={14} aria-hidden="true" focusable="false" /> : <Icon icon={SourceCodeIcon} size={14} />
}

/** Lists the editors on this desktop that can open files in the current checkout. */
function useEditors(directory: string) {
  const access = useWorkspaceAccess()
  const remote = access.remote(directory)
  const [ids, setIds] = useState<EditorId[]>()
  useEffect(() => {
    let current = true
    void installedEditors().then(found => { if (current) setIds(found) })
    return () => { current = false }
  }, [])
  const available = editors.filter(editor => ids?.includes(editor.id) && (!remote || canOpenRemotely(editor)))
  return { access, available, loaded: ids !== undefined }
}

/**
 * Opens a checkout file in a desktop editor. Local files open with the editor's CLI; device files open
 * through the editor's SSH remote, so the session stays on the device. `compact` shows only the preferred editor.
 */
export function OpenInEditor({ directory, path, compact = false }: { directory: string; path: string; compact?: boolean }) {
  const { access, available, loaded } = useEditors(directory)
  const [chosen, setChosen] = useState(preferredEditor)
  const [error, setError] = useState<string>()
  const [opening, setOpening] = useState(false)
  if (!loaded || !available.length) return null
  const editor = available.find(candidate => candidate.id === chosen) ?? available[0]

  async function open(target: Editor) {
    setError(undefined)
    setOpening(true)
    if (target.id !== editor.id) { setChosen(target.id); rememberEditor(target.id) }
    try { await openInEditor(access, target, directory, path) }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)) }
    finally { setOpening(false) }
  }

  const label = editor.id === "finder" ? "Reveal in Finder" : `Open in ${editor.label}`
  const alert = error && <span role="alert" className="min-w-0 basis-full wrap-anywhere text-[11px] text-destructive">{error}</span>
  if (compact) return <>
    <IconButton data-change-action className="relative z-1" label={label} title={label} size="icon-xs" disabled={opening} onClick={() => void open(editor)}>
      <EditorLogo editor={editor} />
    </IconButton>
    {alert}
  </>
  return <>
    <span className="inline-flex items-center">
      <Button type="button" variant="ghost" size="xs" className="rounded-e-none pe-1.5" disabled={opening} onClick={() => void open(editor)}>
        <EditorLogo editor={editor} />{label}
      </Button>
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild>
          <IconButton label="Choose editor" title="Choose editor" size="icon-xs" className="rounded-s-none" disabled={opening}><Icon icon={ArrowDown01Icon} size={12} /></IconButton>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal><WorkspaceMenu variant="project" align="end" sideOffset={4}>
          {available.map(candidate => <DropdownMenu.Item key={candidate.id} onSelect={() => void open(candidate)}>
            <EditorLogo editor={candidate} /><span className="flex-1">{candidate.label}</span>
            {candidate.id === editor.id && <Icon icon={Tick02Icon} size={14} />}
          </DropdownMenu.Item>)}
        </WorkspaceMenu></DropdownMenu.Portal>
      </DropdownMenu.Root>
    </span>
    {alert}
  </>
}
