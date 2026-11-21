import { useCallback, useEffect, useRef, useState } from "react"
import { ArrowLeft01Icon, ComputerIcon, Moon02Icon, Sun01Icon } from "@hugeicons/core-free-icons"
import { RadioGroup } from "radix-ui"
import type { FormEvent, ReactNode } from "react"
import { TitlebarBrand } from "@/components/HeliosMark"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldTitle } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Icon } from "@/components/ui/icon"
import { ScrollEdges } from "@/components/ScrollEdges"
import { Kbd } from "@/components/ui/kbd"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import { resolveBrowserAddress } from "@/features/Workbench"
import { ModelPicker } from "@/components/ModelPicker"
import { usePreferences } from "@/shared/PreferencesProvider"
import type { WorkspaceRunner } from "@/shared/runner"

const allSections = [
  { id: "general", title: "General", description: "Manage workspace preferences, appearance, terminal, and keyboard shortcuts." },
  { id: "agent", title: "Agents", description: "Manage coding agents and choose session defaults." },
  { id: "devices", title: "Devices", description: "Connect and manage remote computers." },
  { id: "connections", title: "Connections", description: "Manage your connection to the Helios hub." },
  { id: "imports", title: "Imports", description: "Bring existing coding-agent conversations into your workspace." },
  { id: "browser", title: "Browser", description: "Set preferences for the embedded preview." },
  { id: "project", title: "Project", description: "Manage this project’s folders across devices." },
] as const

type Section = typeof allSections[number]["id"]
export type SettingsPanels = Partial<Record<"agent" | "devices" | "connections" | "imports" | "project", ReactNode>>
const themes = [
  { value: "system", label: "System", icon: ComputerIcon },
  { value: "light", label: "Light", icon: Sun01Icon },
  { value: "dark", label: "Dark", icon: Moon02Icon },
] as const

function SettingRow({ id, title, description, children }: { id?: string; title: string; description: string; children: ReactNode }) {
  return (
    <Field orientation="horizontal" className="settings-row">
      <FieldContent>
        {id ? <FieldLabel htmlFor={id}>{title}</FieldLabel> : <FieldTitle>{title}</FieldTitle>}
        <FieldDescription>{description}</FieldDescription>
      </FieldContent>
      <div className="settings-control">{children}</div>
    </Field>
  )
}

function PreferenceSelect<T extends string>({ id, value, options, onChange }: {
  id: string; value: T; options: ReadonlyArray<readonly [T, string]>; onChange: (value: T) => void
}) {
  return (
    <Select value={value} onValueChange={(next) => onChange(next as T)}>
      <SelectTrigger id={id}><SelectValue /></SelectTrigger>
      <SelectContent position="popper">
        <SelectGroup>{options.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectGroup>
      </SelectContent>
    </Select>
  )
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
    <form className="settings-home" onSubmit={submit}>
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

export function SettingsPage({ runner, close, nativeOverlay, panels, connecting, projectName, initialSection = "general" }: {
  runner?: WorkspaceRunner; close: () => void; nativeOverlay: boolean; panels?: SettingsPanels; connecting?: boolean; initialSection?: Section; projectName?: string
}) {
  const sections = allSections.filter(section => section.id !== "project" || projectName).map(section =>
    section.id === "project" ? { ...section, title: projectName! } : section)
  const { preferences: prefs, update, reset, storageError } = usePreferences()
  const modifier = navigator.platform.startsWith("Mac") ? "⌘" : "Ctrl"
  const heading = useRef<HTMLHeadingElement>(null)
  const [activeSection, setActiveSection] = useState<Section>(initialSection)

  const selectSection = useCallback((id: Section) => { setActiveSection(id) }, [])

  useEffect(() => { heading.current?.focus() }, [])

  useEffect(() => {
    function navigateByShortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return
      if (document.querySelector('[data-slot="dialog-content"], [role="listbox"][data-state="open"]')) return
      const index = Number(event.key) - 1
      const destination = sections[index]
      if (!destination) return
      event.preventDefault()
      selectSection(destination.id)
    }
    window.addEventListener("keydown", navigateByShortcut)
    return () => window.removeEventListener("keydown", navigateByShortcut)
  }, [selectSection])

  const shortcuts = [
    ["Open settings", modifier, ","],
    ["Open project", modifier, "Shift", "O"],
    ["New session", modifier, "T"],
    ["Search sessions", modifier, "K"],
    ["Toggle left sidebar", modifier, "B"],
    ["Toggle right sidebar", modifier, modifier === "⌘" ? "⌥" : "Alt", "B"],
    ["Next right-sidebar tab", "Ctrl", "Tab"],
    ["Toggle terminal", ...(modifier === "⌘" ? [modifier, "J"] : ["Ctrl", "`"])],
    ["Send prompt", ...(prefs.sendOn === "ctrlEnter" ? [modifier, "Enter"] : ["Enter"])],
  ]

  return (
    <Tabs value={activeSection} onValueChange={value=>selectSection(value as Section)} className="settings-layout">
      <header className="titlebar app-titlebar settings-titlebar" data-mac={nativeOverlay || undefined} data-tauri-drag-region={nativeOverlay || undefined}>
        <div className="titlebar-start" data-tauri-drag-region={nativeOverlay || undefined}>
          <Button variant="ghost" size="icon-sm" onClick={close} disabled={connecting} aria-label="Back to workspace"><Icon icon={ArrowLeft01Icon} /></Button>
          <h1 ref={heading} tabIndex={-1}>Settings</h1>
        </div>
        <TitlebarBrand nativeOverlay={nativeOverlay} loading={connecting} />
      </header>
      <TabsList aria-label="Settings sections" className="settings-nav" variant="navigation">
        {sections.map(({ id, title }, index) => (
          <TabsTrigger key={id} value={id} aria-keyshortcuts={`Meta+${index + 1} Control+${index + 1}`}>{title}</TabsTrigger>
        ))}
      </TabsList>
      <ScrollEdges key={activeSection} label="Settings" viewportClassName="settings-page" bottom={false}>
        <div className="settings-page-inner">
          {storageError && <p role="alert" className="text-sm text-destructive">Preferences could not be saved.</p>}
          {sections.map(({ id, title, description }) => (
            <TabsContent key={id} value={id} className="settings-section">
              <header className="flex flex-col gap-1">
                <h2 id={"settings-" + id} tabIndex={-1}>{title}</h2>
                <p className="text-muted-foreground">{description}</p>
              </header>
              {id === "general" && <FieldGroup className="settings-card gap-0">
                <SettingRow id="preference-sidebar" title="Project sidebar" description="Show projects and saved sessions beside the active workspace.">
                  <Switch id="preference-sidebar" checked={prefs.sidebarVisible} onCheckedChange={(sidebarVisible) => update({ sidebarVisible })} />
                </SettingRow>
                <SettingRow id="preference-context" title="Workbench" description="Show Changes, Files, and Preview beside the conversation.">
                  <Switch id="preference-context" checked={prefs.contextVisible} onCheckedChange={(contextVisible) => update({ contextVisible })} />
                </SettingRow>
                <SettingRow id="preference-send" title="Send prompt with" description="Choose how Enter behaves in the composer.">
                  <PreferenceSelect id="preference-send" value={prefs.sendOn} options={[[ "ctrlEnter", `${modifier}+Enter` ], ["enter", "Enter"]]} onChange={(sendOn) => update({ sendOn })} />
                </SettingRow>
              </FieldGroup>}
              {id === "general" && <section className="flex flex-col gap-3" aria-labelledby="settings-appearance">
                <h3 id="settings-appearance" className="font-medium">Appearance</h3>
                <FieldGroup className="settings-card gap-0">
                <SettingRow title="Theme" description="System follows your operating system appearance.">
                  <RadioGroup.Root className="settings-theme" aria-label="Theme" orientation="horizontal" value={prefs.theme}
                    onValueChange={(theme) => update({ theme: theme as typeof prefs.theme })}>
                    {themes.map(({ value, label, icon }) => <RadioGroup.Item key={value} value={value} aria-label={label} title={label}>
                      <Icon icon={icon} size={16} />
                    </RadioGroup.Item>)}
                  </RadioGroup.Root>
                </SettingRow>
                <SettingRow id="preference-density" title="Interface density" description="Adjust spacing in the workspace and session list.">
                  <PreferenceSelect id="preference-density" value={prefs.density} options={[["comfortable", "Comfortable"], ["compact", "Compact"]]} onChange={(density) => update({ density })} />
                </SettingRow>
              </FieldGroup></section>}
              {(id === "agent" || id === "devices" || id === "connections" || id === "imports" || id === "project") && panels?.[id]}
              {id === "agent" && <FieldGroup className="settings-card gap-0">
                <SettingRow title="Runner status" description={runner ? "Helios sends prompts to the connected runner." : "You can draft prompts while a runner is disconnected."}>
                  <Badge variant={runner ? "success" : "neutral"}>{runner ? "Connected" : "Disconnected"}</Badge>
                </SettingRow>
                <SettingRow id="preference-mode" title="Default agent mode" description="Applies when you create a session.">
                  <PreferenceSelect id="preference-mode" value={prefs.defaultMode} options={[["plan", "Plan"], ["build", "Build"]]} onChange={(defaultMode) => update({ defaultMode })} />
                </SettingRow>
                <SettingRow title="Default model" description="Available models come from the connected runner.">
                  <ModelPicker models={runner?.models ?? []} model={prefs.defaultModel} disabled={!runner} choose={(defaultModel) => update({ defaultModel })} label="Default model" />
                </SettingRow>
              </FieldGroup>}
              {id === "general" && <section className="flex flex-col gap-3" aria-labelledby="settings-terminal">
                <h3 id="settings-terminal" className="font-medium">Terminal</h3>
                <FieldGroup className="settings-card gap-0">
                <SettingRow title="Font size" description="Text size in the terminal dock.">
                  <div className="settings-slider">
                    <Slider min={10} max={22} step={1} value={[prefs.terminalFont]} aria-label="Terminal font size"
                      onValueChange={([terminalFont]) => update({ terminalFont })} />
                    <output>{prefs.terminalFont} px</output>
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
              {id === "browser" && <FieldGroup className="settings-card gap-0">
                <SettingRow id="preference-search" title="Address bar search" description="Choose how the browser handles text that isn’t an address.">
                  <PreferenceSelect id="preference-search" value={prefs.browserSearch} options={[["google", "Google"], ["duckduckgo", "DuckDuckGo"], ["off", "Addresses only"]]} onChange={(browserSearch) => update({ browserSearch })} />
                </SettingRow>
                <SettingRow id="preference-restore" title="Remember browser addresses" description="Restore URLs in open browser tabs when Helios restarts.">
                  <Switch id="preference-restore" checked={prefs.browserRemember} onCheckedChange={(browserRemember) => update({ browserRemember })} />
                </SettingRow>
                <BrowserHomeField key={prefs.browserHome} browserHome={prefs.browserHome} save={(browserHome) => update({ browserHome })} />
              </FieldGroup>}
              {id === "general" && <section className="flex flex-col gap-3" aria-labelledby="settings-shortcuts">
                <h3 id="settings-shortcuts" className="font-medium">Shortcuts</h3>
                <div className="settings-card settings-shortcuts">
                {shortcuts.map(([label, ...keys]) => <div key={label}><span>{label}</span><span className="flex gap-1">{keys.map((key) => <Kbd key={key}>{key}</Kbd>)}</span></div>)}
              </div></section>}
              {id === "general" && <div className="settings-actions">
                <Button variant="outline" size="sm" onClick={reset}>Restore defaults</Button>
              </div>}
            </TabsContent>
          ))}
        </div>
      </ScrollEdges>
    </Tabs>
  )
}
