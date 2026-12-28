import { ComputerIcon, Moon02Icon, Sun01Icon, SunriseIcon, Tick02Icon } from "@hugeicons/core-free-icons"
import { RadioGroup } from "radix-ui"
import { useState } from "react"
import type { CSSProperties, ReactNode } from "react"
import { FieldGroup } from "@/components/ui/field"
import { Icon } from "@/components/ui/icon"
import { Switch } from "@/components/ui/switch"
import { isMacDesktop } from "@/shared/useMacPreference"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { colorThemes, type ColorTheme, type ColorThemeId } from "@/shared/colorThemes"
import { selectedColorTheme, usePreferences, type Preferences } from "@/shared/PreferencesProvider"
import { SidebarCustomizer, type SidebarSample } from "@/app/Sidebar/SidebarCustomizer"
import { SettingRow } from "./SettingRow"

const modes = [
  { value: "system", label: "System", icon: ComputerIcon },
  { value: "light", label: "Light", icon: Sun01Icon },
  { value: "dark", label: "Dark", icon: Moon02Icon },
  { value: "auto", label: "Auto by time of day", icon: SunriseIcon },
] as const

const modeGroupClass = "inline-flex gap-0.5 rounded-lg border bg-muted p-[3px]"
const modeItemClass = "grid h-7 w-8 cursor-pointer place-items-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring data-[state=checked]:bg-card data-[state=checked]:text-foreground data-[state=checked]:shadow-[0_1px_2px_rgb(0_0_0/.1)]"

const hours = Array.from({ length: 24 }, (_, hour) => [String(hour), new Date(2000, 0, 1, hour).toLocaleTimeString([], { hour: "numeric" })] as const)

function HourSelect({ id, label, value, onChange }: { id: string; label: string; value: number; onChange: (hour: number) => void }) {
  return (
    <Select value={String(value)} onValueChange={(hour) => onChange(Number(hour))}>
      <SelectTrigger id={id} aria-label={label} className="min-w-[92px]"><SelectValue /></SelectTrigger>
      <SelectContent position="popper" className="max-h-64">
        <SelectGroup>{hours.map(([value, text]) => <SelectItem key={value} value={value}>{text}</SelectItem>)}</SelectGroup>
      </SelectContent>
    </Select>
  )
}

function Choice<K extends "uiFont" | "density" | "chatWidth" | "liveWork" | "replyMediaOpenIn">({ id, setting, options }: { id: string; setting: K; options: ReadonlyArray<readonly [Preferences[K], string]> }) {
  const { preferences, update } = usePreferences()
  return (
    <Select value={preferences[setting]} onValueChange={(value) => update({ [setting]: value } as Partial<Preferences>)}>
      <SelectTrigger id={id}><SelectValue /></SelectTrigger>
      <SelectContent position="popper">
        <SelectGroup>{options.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectGroup>
      </SelectContent>
    </Select>
  )
}

/** A miniature workspace drawn from the theme's own tokens, so every card previews correctly in either mode. */
function ThemePreview({ theme, dark }: { theme: ColorTheme; dark: boolean }) {
  const t = theme[dark ? "dark" : "light"]
  const line = (width: string, color = t.mutedForeground): CSSProperties => ({ width, background: color, opacity: .35 })
  return (
    <div aria-hidden="true" className="flex h-[88px] overflow-hidden border-b" style={{ background: t.background, borderColor: t.border }}>
      <div className="flex w-[34%] flex-col gap-1.5 border-r px-2 py-2.5" style={{ background: t.sidebar, borderColor: t.border }}>
        <span className="h-1.5 rounded-full" style={line("70%", t.foreground)} />
        <span className="h-3 rounded-[3px]" style={{ background: t.accent }} />
        <span className="h-1.5 rounded-full" style={line("80%")} />
        <span className="h-1.5 rounded-full" style={line("55%")} />
      </div>
      <div className="flex flex-1 flex-col justify-between p-2.5">
        <div className="flex flex-col gap-1.5">
          <span className="ms-auto h-3 w-[46%] rounded-full" style={{ background: t.secondary }} />
          <span className="h-1.5 rounded-full" style={line("90%", t.foreground)} />
          <span className="h-1.5 rounded-full" style={line("65%", t.foreground)} />
        </div>
        <div className="flex h-5 items-center justify-end rounded-[5px] border px-1" style={{ background: t.card, borderColor: t.border }}>
          <span className="size-3 rounded-full" style={{ background: t.primary }} />
        </div>
      </div>
    </div>
  )
}

function ThemePicker() {
  const { preferences, update, dark } = usePreferences()
  const [target, setTarget] = useState<"light" | "dark">()
  const mode = target ?? (dark ? "dark" : "light")
  const previewDark = mode === "dark"
  const setting = previewDark ? "darkColorTheme" : "lightColorTheme"
  return (
    <section className="flex flex-col gap-3" aria-labelledby="settings-color-theme">
      <div className="flex items-center justify-between gap-3">
        <h3 id="settings-color-theme" className="font-medium">Theme</h3>
        <RadioGroup.Root aria-label="Theme appearance" orientation="horizontal" value={mode}
          onValueChange={(value) => setTarget(value as "light" | "dark")} className={modeGroupClass}>
          <RadioGroup.Item value="light" aria-label="Light theme" title="Light theme" className={modeItemClass}>
            <Icon icon={Sun01Icon} size={16} />
          </RadioGroup.Item>
          <RadioGroup.Item value="dark" aria-label="Dark theme" title="Dark theme" className={modeItemClass}>
            <Icon icon={Moon02Icon} size={16} />
          </RadioGroup.Item>
        </RadioGroup.Root>
      </div>
      <RadioGroup.Root aria-label={previewDark ? "Dark color theme" : "Light color theme"}
        value={selectedColorTheme(preferences, previewDark)} onValueChange={(value) => update({ [setting]: value as ColorThemeId })}
        className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3">
        {colorThemes.map(theme => (
          <RadioGroup.Item key={theme.id} value={theme.id}
            className="group flex flex-col overflow-hidden rounded-lg border border-border/60 bg-(--settings-surface) text-start transition-colors hover:border-foreground/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-[state=checked]:border-foreground/35">
            <ThemePreview theme={theme} dark={previewDark} />
            <span className="flex flex-col gap-0.5 px-3 py-2.5">
              <span className="flex items-start justify-between gap-1.5 font-medium">
                {theme.name}
                <Icon icon={Tick02Icon} size={14} aria-hidden="true" className="mt-0.5 shrink-0 invisible group-data-[state=checked]:visible" />
              </span>
              <span className="text-[length:12px] text-muted-foreground">{theme.description}</span>
            </span>
          </RadioGroup.Item>
        ))}
      </RadioGroup.Root>
    </section>
  )
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return <section className="flex flex-col gap-3" aria-labelledby={id}>
    <h3 id={id} className="font-medium">{title}</h3>
    {children}
  </section>
}

export function AppearanceSettings({ sidebarSample }: { sidebarSample: SidebarSample }) {
  const { preferences, update, highRefreshRateError } = usePreferences()
  return <>
    <ThemePicker />
    <Section id="settings-customize" title="Customize">
      <FieldGroup className="rounded-lg border bg-(--settings-surface) gap-0">
        <SettingRow title="Mode" description="System follows your operating system. Auto switches between light and dark at the times you set.">
          <RadioGroup.Root id="appearance-mode" className={modeGroupClass} aria-label="Mode" orientation="horizontal" value={preferences.theme}
            onValueChange={(theme) => update({ theme: theme as Preferences["theme"] })}>
            {modes.map(({ value, label, icon }) => <RadioGroup.Item className={modeItemClass} key={value} value={value} aria-label={label}>
              <Icon icon={icon} size={16} />
            </RadioGroup.Item>)}
          </RadioGroup.Root>
        </SettingRow>
        {preferences.theme === "auto" && <SettingRow id="appearance-light-at" title="Auto schedule" description={preferences.autoLightAt === preferences.autoDarkAt ? "Choose different times to switch to light and dark." : "Light from the first time, dark from the second, on this computer’s clock."}>
          <div className="flex items-center gap-2">
            <HourSelect id="appearance-light-at" label="Switch to light at" value={preferences.autoLightAt} onChange={autoLightAt => update({ autoLightAt })} />
            <span className="text-muted-foreground" aria-hidden="true">to</span>
            <HourSelect id="appearance-dark-at" label="Switch to dark at" value={preferences.autoDarkAt} onChange={autoDarkAt => update({ autoDarkAt })} />
          </div>
        </SettingRow>}
        <SettingRow id="appearance-font" title="Interface font" description="Code and the terminal keep Geist Mono.">
          <Choice id="appearance-font" setting="uiFont" options={[["geist", "Geist"], ["system", "System"]]} />
        </SettingRow>
        {isMacDesktop && <SettingRow id="appearance-high-refresh-rate" title="High refresh rate"
          description={highRefreshRateError || "Match the display’s refresh rate for smoother scrolling and animations. May use more battery."}>
          <Switch id="appearance-high-refresh-rate" checked={preferences.highRefreshRate}
            onCheckedChange={highRefreshRate => update({ highRefreshRate })} />
        </SettingRow>}
      </FieldGroup>
    </Section>
    <Section id="settings-chat-view" title="Chat view">
      <FieldGroup className="rounded-lg border bg-(--settings-surface) gap-0">
        <SettingRow id="appearance-chat-width" title="Conversation width" description="Normal keeps lines short to read. Wide fills most of the pane.">
          <Choice id="appearance-chat-width" setting="chatWidth" options={[["normal", "Normal"], ["wide", "Wide"]]} />
        </SettingRow>
        <SettingRow id="appearance-live-work" title="Work while running" description="How much an agent shows while it works. Expand Working to see every step.">
          <Choice id="appearance-live-work" setting="liveWork" options={[["verbose", "Every step"], ["summary", "Latest step"], ["status", "Status only"]]} />
        </SettingRow>
        <SettingRow id="appearance-reply-media" title="Open images and videos in" description="Where images and videos in chat open when you select them.">
          <Choice id="appearance-reply-media" setting="replyMediaOpenIn" options={[["dialog", "Dialog"], ["sidebar", "Right sidebar"]]} />
        </SettingRow>
      </FieldGroup>
    </Section>
    <Section id="settings-sidebar" title="Sidebar">
      <SidebarCustomizer sample={sidebarSample} />
    </Section>
  </>
}
