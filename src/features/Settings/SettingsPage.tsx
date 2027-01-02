import { isTauri } from "@tauri-apps/api/core"
import type { SidebarSample } from "@/app/Sidebar/SidebarCustomizer"
import { AppearanceSettings } from "./components/AppearanceSettings"
import { DesktopNotifications } from "./components/DesktopNotifications"
import { UsageAlerts } from "./components/UsageAlerts"
import { BrowserProfiles } from "./components/BrowserProfiles"
import { WorkspaceShortcuts } from "./components/WorkspaceShortcuts"
import { useExternalPreviewPreference } from "@/shared/useExternalPreviewPreference"
import { SettingsHeading } from "./components/SettingsHeading"
import { OpenUpdatesContext } from "./OpenUpdates"
import { settingsSections, type SettingsSection } from "./sections"
import { useEffect, useRef, useState } from "react"
import type { FormEvent, ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { ScrollEdges } from "@/components/ScrollEdges"
import { Kbd } from "@/components/ui/kbd"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tabs, TabsContent } from "@/components/ui/tabs"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import { resolveBrowserAddress } from "@/features/Workbench"
import { usePreferences } from "@/shared/PreferencesProvider"
import { isMacDesktop } from "@/shared/useMacPreference"
import type { WorkspaceRunner } from "@/shared/runner"
import { gitHubMergeMethods, type GitHubMergeMethod } from "@/shared/github"
import { ModelPicker } from "@/components/Models/ModelPicker"
import { BackgroundHubSettings } from "./BackgroundHub"
import { SettingRow } from "./components/SettingRow"
import { SettingsNav } from "./components/SettingsNav"
import { UsagePage } from "@/features/Usage"
import { editors, installedEditors, rememberEditor, usePreferredEditor, type EditorId } from "@/features/Workbench"

export type SettingsPanels = Partial<Record<"general" | "agent" | "devices" | "imports" | "project" | "updates" | "worktrees", ReactNode>>

function PreferenceSelect<T extends string>({ id, value, options, onChange }: {
  id: string; value: T; options: ReadonlyArray<readonly [T, string]>; onChange: (value: T) => void
}) {
  return (
    <Select value={value} onValueChange={(next) => onChange(next as T)}>
      <SelectTrigger id={id}><SelectValue /></SelectTrigger>
      <SelectContent position="popper" className="max-h-64">
        <SelectGroup>{options.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectGroup>
      </SelectContent>
    </Select>
  )
}

function ExternalPreviewSetting() {
  const { enabled, save, error } = useExternalPreviewPreference()
  return <SettingRow id="preference-external-localhost" title="Allow localhost in external browser" description={error || "Show an action to open local and forwarded previews in your default browser."}>
    <Switch id="preference-external-localhost" checked={enabled} onCheckedChange={save} />
  </SettingRow>
}

function DefaultEditorSetting() {
  const preferred = usePreferredEditor()
  const [installed, setInstalled] = useState<EditorId[]>()
  useEffect(() => { void installedEditors().then(setInstalled) }, [])
  const available = editors.filter(editor => installed?.includes(editor.id))
  const value = available.find(editor => editor.id === preferred)?.id ?? available[0]?.id
  return <SettingRow id="default-editor" title="Default editor" description="Used when opening files and folders on this desktop. Choose another editor from the menu when needed.">
    <Select value={value} onValueChange={value => rememberEditor(value as EditorId)} disabled={!available.length}>
      <SelectTrigger id="default-editor"><SelectValue placeholder={installed ? "No editors available" : "Loading…"} /></SelectTrigger>
      <SelectContent position="popper"><SelectGroup>{available.map(editor => <SelectItem key={editor.id} value={editor.id}>{editor.label}</SelectItem>)}</SelectGroup></SelectContent>
    </Select>
  </SettingRow>
}

function BrowserHomeField({ browserHome, save }: { browserHome: string; save: (value: string) => void }) {
  const [draft, setDraft] = useState(browserHome)
  const [error, setError] = useState("")

  function submit(event: FormEvent) {
    event.preventDefault()
    try {
      const address = draft.trim() ? resolveBrowserAddress(draft, "off") : ""
      setDraft(address)
      setError("")
      save(address)
    } catch {
      setError("Enter a valid web address or leave the field empty.")
    }
  }

  return (
    <form className="border-t px-4 py-3" onSubmit={submit}>
      <Field data-invalid={Boolean(error)}>
        <FieldLabel htmlFor="browser-home">Start page</FieldLabel>
        <FieldDescription>Opens in new browser panes without a saved address.</FieldDescription>
        <div className="flex items-center gap-2">
          <Input id="browser-home" aria-invalid={Boolean(error)} autoCapitalize="none" spellCheck={false} value={draft}
            placeholder="https://example.com" onChange={(event) => { setDraft(event.currentTarget.value); setError("") }} />
          <Button type="submit" variant="outline" disabled={draft === browserHome}>Save</Button>
        </div>
        {error && <FieldError>{error}</FieldError>}
      </Field>
    </form>
  )
}

export function SettingsPage({ active, runner, panels, activeSection, selectSection, sidebarHeader, header, sidebarSample }: {
  active: boolean; runner?: WorkspaceRunner; panels?: SettingsPanels; activeSection: SettingsSection; selectSection: (section: SettingsSection) => void
  /** Top row of the sections sidebar, such as the window controls band and Back/Forward. */
  sidebarHeader?: ReactNode
  /** Top row above the section content, such as notices. */
  header?: ReactNode
  /** What the sidebar row preview shows in Appearance. */
  sidebarSample: SidebarSample
}) {
  const { preferences: prefs, update, reset, storageError, keepAwakeError } = usePreferences()
  const modifier = navigator.platform.startsWith("Mac") ? "⌘" : "Ctrl"
  const heading = useRef<HTMLHeadingElement>(null)
  const [visitedPanels, setVisitedPanels] = useState<SettingsSection[]>([])
  if (!active && visitedPanels.length) setVisitedPanels([])
  if (active && ["devices", "imports", "worktrees", "updates"].includes(activeSection) && !visitedPanels.includes(activeSection)) {
    setVisitedPanels([...visitedPanels, activeSection])
  }

  useEffect(() => { if (active) heading.current?.focus({ preventScroll: true }) }, [active])
  useEffect(() => { document.querySelector('[data-slot="settings-page"]')?.scrollTo(0, 0) }, [activeSection])

  useEffect(() => {
    if (!active) return
    function navigateByShortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return
      if (document.querySelector('[data-slot="dialog-content"], [role="listbox"][data-state="open"]')) return
      const index = Number(event.key) - 1
      const destination = settingsSections[index]
      if (!destination) return
      event.preventDefault()
      selectSection(destination.id)
    }
    window.addEventListener("keydown", navigateByShortcut)
    return () => window.removeEventListener("keydown", navigateByShortcut)
  }, [active, selectSection])

  const shortcuts = [
    ["Open settings", modifier, ","],
    ["Open project", modifier, "Shift", "O"],
    ["New session", modifier, "N"],
    ["Open command palette", modifier, "K"],
    ["Toggle left sidebar", modifier, "B"],
    ["Toggle right sidebar", modifier, modifier === "⌘" ? "⌥" : "Alt", "B"],
    ["New right-sidebar tab", modifier, "T"],
    ["Next tab in the active pane", "Ctrl", "Tab"],
    ...(modifier === "⌘" ? [["Close active terminal or right-sidebar tab", modifier, "W"]] : []),
    ["End terminal and close its tab", "Ctrl", "D"],
    ["Toggle terminal", ...(modifier === "⌘" ? [modifier, "J"] : ["Ctrl", "`"])],
    ["Send prompt when idle", ...(prefs.sendOn === "ctrlEnter" ? [modifier, "Enter"] : ["Enter"])],
    ["Send as a temporary chat (new chat)", modifier, "Shift", "Enter"],
    ["Start in a new chat and stay here (new chat)", ...(prefs.sendOn === "ctrlEnter" ? [modifier, modifier === "⌘" ? "⌥" : "Alt", "Enter"] : [modifier, "Enter"])],
    ["Use preferred follow-up action", "Enter"],
    [prefs.runningMessageAction === "steer" ? "Queue during a run" : "Steer during a run", modifier, "Enter"],
  ]

  return (
    <OpenUpdatesContext.Provider value={() => selectSection("updates")}>
    <Tabs orientation="vertical" value={activeSection} onValueChange={value=>selectSection(value as SettingsSection)} className="flex min-h-0 min-w-0 flex-1 gap-0">
      {/* Sections sit in a column like the chat list, keeping the pill appearance, on the page surface. */}
      <SettingsNav header={sidebarHeader} headingRef={heading} selectSection={selectSection} />
      <div className="@container relative flex min-h-0 min-w-0 flex-1 flex-col">
      {header}
      <ScrollEdges label="Settings" viewportClassName={"px-[clamp(16px,5vw,40px)] pt-5 pb-11 [container-type:size]"} viewportSlot="settings-page" bottom={false}>
        <div className="mx-auto flex max-w-[880px] flex-col gap-8 text-[length:14px] @max-[440px]:gap-6">
          {storageError && <p role="alert" className="text-sm text-destructive">Preferences could not be saved.</p>}
          {settingsSections.map(({ id, title, description }) => (
            <TabsContent key={id} value={id} data-slot="settings-section" className="flex flex-col gap-[18px] data-[state=inactive]:hidden" forceMount={visitedPanels.includes(id) ? true : undefined}>
              {(id !== "project" || !panels?.project) && <header className="flex flex-col gap-1">
                <SettingsHeading data-focus-default id={"settings-" + id}>{title}</SettingsHeading>
                <p className="text-muted-foreground">{description}</p>
              </header>}
              {id === "general" && <FieldGroup className="rounded-lg border bg-(--settings-surface) gap-0">
                {panels?.general}
                {isTauri() && <DefaultEditorSetting />}
                {isMacDesktop && <SettingRow id="keep-awake" title="Keep Mac awake while Helios is running"
                  description={keepAwakeError || "Prevent idle sleep, even on battery. The screen can still turn off or lock. After you quit, this lasts only while background runs are working."}>
                  <Switch id="keep-awake" checked={prefs.keepAwake} onCheckedChange={keepAwake => update({ keepAwake })} />
                </SettingRow>}
                <SettingRow id="file-open-mode" title="Open files in" description="Open project files ready to edit, or read-only with an Edit button.">
                  <PreferenceSelect id="file-open-mode" value={prefs.fileOpenMode} options={[["edit", "Edit mode"], ["view", "View only"]]} onChange={fileOpenMode => update({ fileOpenMode })} />
                </SettingRow>
                <SettingRow id="sidebar-view" title="Sidebar view" description="Browse chats by project or see activity across projects.">
                  <PreferenceSelect id="sidebar-view" value={prefs.sidebarView} options={[["project", "Project"], ["activity", "Activity"]]} onChange={sidebarView => update({ sidebarView })} />
                </SettingRow>
                <SettingRow id="temporary-hours" title="Temporary chat lifetime" description="Starts when you send the first message.">
                  <PreferenceSelect id="temporary-hours" value={prefs.temporaryHours} options={[["1", "1 hour"], ["3", "3 hours"], ["5", "5 hours"]]} onChange={temporaryHours => update({ temporaryHours })} />
                </SettingRow>
                <SettingRow id="preference-send" title="Send prompt with" description="Choose how to send when the chat is idle.">
                  <PreferenceSelect id="preference-send" value={prefs.sendOn} options={[[ "ctrlEnter", `${modifier}+Enter` ], ["enter", "Enter"]]} onChange={(sendOn) => update({ sendOn })} />
                </SettingRow>
                <SettingRow id="running-message-action" title="Follow-ups during a run" description={`Enter and the send button use this action. ${modifier}+Enter uses the other action. Steering requires a supported agent.`}>
                  <PreferenceSelect id="running-message-action" value={prefs.runningMessageAction} options={[["queue", "Queue"], ["steer", "Steer"]]} onChange={runningMessageAction => update({ runningMessageAction })} />
                </SettingRow>
                <SettingRow id="allow-parallel-threads" title="Allow Parallel Threads" description="Show Compare in the model picker to send one prompt to 2–4 models, each in its own linked chat using its account’s allowance or incurring API charges. Off by default.">
                  <Switch id="allow-parallel-threads" checked={prefs.allowParallelThreads} onCheckedChange={allowParallelThreads => update({ allowParallelThreads })} />
                </SettingRow>
                <SettingRow id="visual-replies" title="Visual replies" description="Let agents answer with tables, stats, charts, checklists, and clickable choices. Applies to new turns.">
                  <PreferenceSelect id="visual-replies" value={prefs.visualReplies} options={[["prefer", "Prefer visuals"], ["auto", "When asked"], ["off", "Off"]]} onChange={visualReplies => update({ visualReplies })} />
                </SettingRow>
                {active && runner?.models?.length ? <SettingRow id="ask-model" title="Ask model" description="The agent and model that answer a selection you Ask about in a side chat.">
                  <ModelPicker models={runner.models} model={runner.models.some(model => model.id === prefs.askModelId) ? prefs.askModelId : undefined}
                    usage={runner.usage} onRefresh={runner.refreshModels} label="Same as the chat" choose={askModelId => update({ askModelId })} />
                </SettingRow> : null}
              </FieldGroup>}
              {id === "general" && <BackgroundHubSettings />}
              {id === "appearance" && <AppearanceSettings sidebarSample={sidebarSample} />}
              {(id === "agent" || id === "devices" || id === "imports" || id === "project" || id === "worktrees" || id === "updates") && panels?.[id]}
              {id === "general" && <section className="flex flex-col gap-3" aria-labelledby="settings-pull-requests">
                <h3 id="settings-pull-requests" className="font-medium">Pull requests</h3>
                <FieldGroup className="rounded-lg border bg-(--settings-surface) gap-0">
                <SettingRow id="merge-method" title="Merge method" description="The method a pull request’s Merge button starts with. Repositories that don’t allow it use their first allowed method.">
                  <PreferenceSelect id="merge-method" value={prefs.mergeMethod} options={Object.entries(gitHubMergeMethods) as [GitHubMergeMethod, string][]} onChange={mergeMethod => update({ mergeMethod })} />
                </SettingRow>
                <SettingRow id="delete-merged-branch" title="Delete branch after merging" description="Removes the pull request’s branch on GitHub after Helios merges it. Branches from forks stay.">
                  <Switch id="delete-merged-branch" checked={prefs.deleteMergedBranch} onCheckedChange={deleteMergedBranch => update({ deleteMergedBranch })} />
                </SettingRow>
              </FieldGroup></section>}
              {id === "general" && <section className="flex flex-col gap-3" aria-labelledby="settings-terminal">
                <h3 id="settings-terminal" className="font-medium">Terminal</h3>
                <FieldGroup className="rounded-lg border bg-(--settings-surface) gap-0">
                <SettingRow title="Font size" description="Text size in the terminal dock.">
                  <div className="flex w-[clamp(90px,16vw,175px)] items-center gap-2">
                    <Slider min={10} max={22} step={1} value={[prefs.terminalFont]} aria-label="Terminal font size"
                      onValueChange={([terminalFont]) => update({ terminalFont })} />
                    <output className="shrink-0 text-muted-foreground tabular-nums">{prefs.terminalFont} px</output>
                  </div>
                </SettingRow>
                <SettingRow id="preference-cursor" title="Cursor style" description="Shape of the terminal caret.">
                  <PreferenceSelect id="preference-cursor" value={prefs.terminalCursor} options={[["block", "Block"], ["bar", "Bar"], ["underline", "Underline"]]} onChange={(terminalCursor) => update({ terminalCursor })} />
                </SettingRow>
                <SettingRow id="preference-blink" title="Blinking cursor" description="Animate the caret in the focused terminal.">
                  <Switch id="preference-blink" checked={prefs.terminalBlink} onCheckedChange={(terminalBlink) => update({ terminalBlink })} />
                </SettingRow>
                <SettingRow id="preference-scrollback" title="Scrollback" description="Number of lines retained in the terminal view.">
                  <PreferenceSelect id="preference-scrollback" value={String(prefs.terminalScrollback)} options={[["1000", "1,000 lines"], ["3000", "3,000 lines"], ["10000", "10,000 lines"], ["20000", "20,000 lines"]]} onChange={(value) => update({ terminalScrollback: Number(value) })} />
                </SettingRow>
              </FieldGroup></section>}
              {id === "browser" && <><FieldGroup className="rounded-lg border bg-(--settings-surface) gap-0">
                <SettingRow id="preference-search" title="Address bar search" description="Choose how the browser handles text that isn’t an address.">
                  <PreferenceSelect id="preference-search" value={prefs.browserSearch} options={[["google", "Google"], ["duckduckgo", "DuckDuckGo"], ["off", "Addresses only"]]} onChange={(browserSearch) => update({ browserSearch })} />
                </SettingRow>
                {isTauri() && <SettingRow id="preference-search-suggestions" title="Search suggestions" description="Sends what you type in the address bar to your search engine to suggest searches. Never in private tabs.">
                  <Switch id="preference-search-suggestions" checked={prefs.browserSearchSuggestions} disabled={prefs.browserSearch === "off"} onCheckedChange={(browserSearchSuggestions) => update({ browserSearchSuggestions })} />
                </SettingRow>}
                <SettingRow id="preference-restore" title="Remember browser addresses" description="Restore URLs in open browser tabs when Helios restarts.">
                  <Switch id="preference-restore" checked={prefs.browserRemember} onCheckedChange={(browserRemember) => update({ browserRemember })} />
                </SettingRow>
                {isTauri() && <SettingRow id="preference-links" title="Open links in" description="Where web links in chat open. Hold ⌘ or Ctrl while clicking to use the other one.">
                  <PreferenceSelect id="preference-links" value={prefs.browserLinks} options={[["external", "Default browser"], ["helios", "Helios browser"]]} onChange={(browserLinks) => update({ browserLinks })} />
                </SettingRow>}
                {isTauri() && <ExternalPreviewSetting />}
                {isTauri() && <BrowserHomeField key={prefs.browserHome} browserHome={prefs.browserHome} save={(browserHome) => update({ browserHome })} />}
              </FieldGroup>
              {isTauri() && <BrowserProfiles />}</>}
              {id === "general" && isTauri() && <DesktopNotifications />}
              {id === "general" && <section className="flex flex-col gap-3" aria-labelledby="settings-shortcuts">
                <h3 id="settings-shortcuts" className="font-medium">Shortcuts</h3>
                <div className="rounded-lg border bg-(--settings-surface) divide-y divide-border">
                {shortcuts.map(([label, ...keys]) => <div key={label} className="flex min-h-11 items-center justify-between gap-2 px-4 py-2"><span>{label}</span><span className="flex gap-1">{keys.map((key) => <Kbd key={key}>{key}</Kbd>)}</span></div>)}
                <WorkspaceShortcuts mac={modifier === "⌘"} />
              </div></section>}
              {id === "general" && <div className="flex justify-end">
                <Button variant="outline" size="sm" onClick={reset}>Restore defaults</Button>
              </div>}
              {id === "usage" && <><UsagePage usage={runner?.usage} /><UsageAlerts /></>}
            </TabsContent>
          ))}
        </div>
      </ScrollEdges>
      </div>
    </Tabs>
    </OpenUpdatesContext.Provider>
  )
}
