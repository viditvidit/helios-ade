import { useExternalPreviewPreference } from "@/shared/useExternalPreviewPreference"
import { SettingsHeading } from "./components/SettingsHeading"
import { TitleBar } from "@/components/TitleBar"
import { OpenUpdatesContext } from "./OpenUpdates"
import { settingsSections, type SettingsSection } from "./sections"
import { useEffect, useRef, useState } from "react"
import { ArrowLeft01Icon, ComputerIcon, Moon02Icon, Sun01Icon } from "@hugeicons/core-free-icons"
import { RadioGroup } from "radix-ui"
import type { FormEvent, ReactNode } from "react"
import { TitlebarBrand } from "@/components/Brand/HeliosMark"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Icon } from "@/components/ui/icon"
import { ScrollEdges } from "@/components/ScrollEdges"
import { Kbd } from "@/components/ui/kbd"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import { resolveBrowserAddress } from "@/features/Workbench"
import { usePreferences } from "@/shared/PreferencesProvider"
import { gitHubInboxViews } from "@/shared/github"
import type { WorkspaceRunner } from "@/shared/runner"
import { SettingRow } from "./components/SettingRow"
import { UsagePage } from "@/features/Usage"

export type SettingsPanels = Partial<Record<"agent" | "devices" | "connections" | "imports" | "project" | "updates", ReactNode>>
const themes = [
  { value: "system", label: "System", icon: ComputerIcon },
  { value: "light", label: "Light", icon: Sun01Icon },
  { value: "dark", label: "Dark", icon: Moon02Icon },
] as const

function PreferenceSelect<T extends string>({ id, value, options, onChange }: {
  id: string; value: T; options: ReadonlyArray<readonly [T, string]>; onChange: (value: T) => void
}) {
  return (
    <Select value={value} onValueChange={(next) => onChange(next as T)}>
      <SelectTrigger id={id} className="max-w-full border-border/30 focus-visible:bg-muted data-open:bg-muted"><SelectValue /></SelectTrigger>
      <SelectContent align="end" className="max-w-(--radix-select-content-available-width) border border-border/30 ring-0">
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

export function SettingsPage({ runner, close, nativeOverlay, panels, connecting, activeSection, selectSection }: {
  runner?: WorkspaceRunner; close: () => void; nativeOverlay: boolean; panels?: SettingsPanels; connecting?: boolean; activeSection: SettingsSection; selectSection: (section: SettingsSection) => void
}) {
  const { preferences: prefs, update, reset, storageError } = usePreferences()
  const modifier = navigator.platform.startsWith("Mac") ? "⌘" : "Ctrl"
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => { heading.current?.focus() }, [])
  useEffect(() => { document.querySelector('[data-slot="settings-page"]')?.scrollTo(0, 0) }, [activeSection])

  useEffect(() => {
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
  }, [selectSection])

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
    ["Use preferred follow-up action", "Enter"],
    [prefs.runningMessageAction === "steer" ? "Queue during a run" : "Steer during a run", modifier, "Enter"],
  ]

  return (
    <OpenUpdatesContext.Provider value={() => selectSection("updates")}>
    <Tabs value={activeSection} onValueChange={value=>selectSection(value as SettingsSection)} className="@container flex min-h-0 min-w-0 flex-1 flex-col gap-0">
      <TitleBar nativeOverlay={nativeOverlay} settings start={<>
          <Button variant="ghost" size="icon-sm" onClick={close} disabled={connecting} aria-label="Back to workspace"><Icon icon={ArrowLeft01Icon} /></Button>
          <h1 className="text-[length:14px] font-semibold outline-none" ref={heading}>Settings</h1>
        </>}>
        <TitlebarBrand nativeOverlay={nativeOverlay} loading={connecting} />
      </TitleBar>
      <TabsList aria-label="Settings sections" className="flex w-full shrink-0 flex-wrap justify-center gap-2 px-4 pt-4 pb-2.5 @max-[440px]:gap-1" variant="navigation">
        {settingsSections.map(({ id, title }, index) => (
          <TabsTrigger className="group-data-[variant=navigation]/tabs-list:data-[state=active]:bg-[color-mix(in_srgb,#4f7bc8_13%,var(--background))] group-data-[variant=navigation]/tabs-list:data-[state=active]:text-[#315b99] dark:group-data-[variant=navigation]/tabs-list:data-[state=active]:text-[#a2c1f2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            key={id} value={id} aria-keyshortcuts={`Meta+${index + 1} Control+${index + 1}`}>{title}</TabsTrigger>
        ))}
      </TabsList>
      <ScrollEdges label="Settings" viewportClassName={"px-[clamp(16px,5vw,40px)] pt-5 pb-11 [container-type:size]"} viewportSlot="settings-page" bottom={false}>
        <div className="mx-auto flex max-w-[730px] flex-col gap-8 text-[length:14px] @max-[440px]:gap-6">
          {storageError && <p role="alert" className="text-sm text-destructive">Preferences could not be saved.</p>}
          {settingsSections.map(({ id, title, description }) => (
            <TabsContent key={id} value={id} data-slot="settings-section" className="flex flex-col gap-[18px] data-[state=inactive]:hidden" forceMount={id === "devices" || id === "connections" || id === "imports" ? true : undefined}>
              {(id !== "project" || !panels?.project) && <header className="flex flex-col gap-1">
                <SettingsHeading id={"settings-" + id}>{title}</SettingsHeading>
                <p className="text-muted-foreground">{description}</p>
              </header>}
              {id === "general" && <FieldGroup className="rounded-lg border bg-(--settings-surface) gap-0">
                <SettingRow id="temporary-hours" title="Temporary chat lifetime" description="Starts when you send the first message.">
                  <PreferenceSelect id="temporary-hours" value={prefs.temporaryHours} options={[["1", "1 hour"], ["3", "3 hours"], ["5", "5 hours"]]} onChange={temporaryHours => update({ temporaryHours })} />
                </SettingRow>
                <SettingRow id="preference-send" title="Send prompt with" description="Choose how to send when the chat is idle.">
                  <PreferenceSelect id="preference-send" value={prefs.sendOn} options={[[ "ctrlEnter", `${modifier}+Enter` ], ["enter", "Enter"]]} onChange={(sendOn) => update({ sendOn })} />
                </SettingRow>
                <SettingRow id="running-message-action" title="Follow-ups during a run" description={`Enter and the send button use this action. ${modifier}+Enter uses the other action. Steering requires a supported agent.`}>
                  <PreferenceSelect id="running-message-action" value={prefs.runningMessageAction} options={[["queue", "Queue"], ["steer", "Steer"]]} onChange={runningMessageAction => update({ runningMessageAction })} />
                </SettingRow>
                <SettingRow id="preference-native-threads" title="Show agent-native threads" description="Include linked Codex, Cursor, and Antigravity history in chat lists.">
                  <Switch id="preference-native-threads" checked={prefs.showAgentNativeThreads} onCheckedChange={(showAgentNativeThreads) => update({ showAgentNativeThreads })} />
                </SettingRow>
              </FieldGroup>}
              {id === "general" && <section className="flex flex-col gap-3" aria-labelledby="settings-appearance">
                <h3 id="settings-appearance" className="font-medium">Appearance</h3>
                <FieldGroup className="rounded-lg border bg-(--settings-surface) gap-0">
                <SettingRow title="Theme" description="System follows your operating system appearance.">
                  <RadioGroup.Root className="inline-flex gap-0.5 rounded-lg border bg-muted p-[3px]" aria-label="Theme" orientation="horizontal" value={prefs.theme}
                    onValueChange={(theme) => update({ theme: theme as typeof prefs.theme })}>
                    {themes.map(({ value, label, icon }) => <RadioGroup.Item className="grid h-7 w-8 cursor-pointer place-items-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring data-[state=checked]:bg-card data-[state=checked]:text-foreground data-[state=checked]:shadow-[0_1px_2px_rgb(0_0_0/.1)]" key={value} value={value} aria-label={label}>
                      <Icon icon={icon} size={16} />
                    </RadioGroup.Item>)}
                  </RadioGroup.Root>
                </SettingRow>
              </FieldGroup></section>}
              {(id === "agent" || id === "devices" || id === "connections" || id === "imports" || id === "project" || id === "updates") && panels?.[id]}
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
              {id === "browser" && <FieldGroup className="rounded-lg border bg-(--settings-surface) gap-0">
                <SettingRow id="preference-search" title="Address bar search" description="Choose how the browser handles text that isn’t an address.">
                  <PreferenceSelect id="preference-search" value={prefs.browserSearch} options={[["google", "Google"], ["duckduckgo", "DuckDuckGo"], ["off", "Addresses only"]]} onChange={(browserSearch) => update({ browserSearch })} />
                </SettingRow>
                <SettingRow id="preference-restore" title="Remember browser addresses" description="Restore URLs in open browser tabs when Helios restarts.">
                  <Switch id="preference-restore" checked={prefs.browserRemember} onCheckedChange={(browserRemember) => update({ browserRemember })} />
                </SettingRow>
                <ExternalPreviewSetting />
                <BrowserHomeField key={prefs.browserHome} browserHome={prefs.browserHome} save={(browserHome) => update({ browserHome })} />
              </FieldGroup>}
              {id === "git" && <FieldGroup className="gap-0 rounded-lg border border-border/30 bg-(--settings-surface) [&>[data-setting-row]]:border-border/30">
                <SettingRow id="preference-pull-request-view" title="Pull request view" description="Choose how the Code review sidebar groups pull requests.">
                  <PreferenceSelect id="preference-pull-request-view" value={prefs.pullRequestView}
                    options={gitHubInboxViews.map(view => [view.value, view.label] as const)} onChange={pullRequestView => update({ pullRequestView })} />
                </SettingRow>
                <SettingRow id="preference-pr-worktree" title="New worktree for PR chats" description="Preselect a new worktree when you choose Work on PR.">
                  <Switch id="preference-pr-worktree" checked={prefs.gitWorktreeForPullRequests} onCheckedChange={gitWorktreeForPullRequests => update({ gitWorktreeForPullRequests })} />
                </SettingRow>
                <SettingRow id="preference-pr-draft" title="Create pull requests as drafts" description="Preselect Create as draft when opening a pull request.">
                  <Switch id="preference-pr-draft" checked={prefs.gitDraftPullRequests} onCheckedChange={gitDraftPullRequests => update({ gitDraftPullRequests })} />
                </SettingRow>
                <SettingRow id="preference-pr-merge" title="Preferred merge method" description="Preselect this method when the repository allows it.">
                  <PreferenceSelect id="preference-pr-merge" value={prefs.gitMergeMethod}
                    options={[["default", "First allowed"], ["merge", "Merge commit"], ["squash", "Squash and merge"], ["rebase", "Rebase and merge"]]}
                    onChange={gitMergeMethod => update({ gitMergeMethod })} />
                </SettingRow>
              </FieldGroup>}
              {id === "general" && <section className="flex flex-col gap-3" aria-labelledby="settings-shortcuts">
                <h3 id="settings-shortcuts" className="font-medium">Shortcuts</h3>
                <div className="rounded-lg border bg-(--settings-surface) divide-y divide-border">
                {shortcuts.map(([label, ...keys]) => <div key={label} className="flex min-h-11 items-center justify-between gap-2 px-4 py-2"><span>{label}</span><span className="flex gap-1">{keys.map((key) => <Kbd key={key}>{key}</Kbd>)}</span></div>)}
              </div></section>}
              {id === "general" && <div className="flex justify-end">
                <Button variant="outline" size="sm" onClick={reset}>Restore defaults</Button>
              </div>}
              {id === "usage" && <UsagePage usage={runner?.usage} />}
            </TabsContent>
          ))}
        </div>
      </ScrollEdges>
    </Tabs>
    </OpenUpdatesContext.Provider>
  )
}
