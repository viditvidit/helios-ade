import { useEffect, useEffectEvent, useRef } from "react"
import { ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons"
import { RadioGroup } from "radix-ui"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { colorThemes } from "@/shared/colorThemes"
import { usePreferences, type Preferences } from "@/shared/PreferencesProvider"
import { modes } from "./AppearanceSettings"

/**
 * A floating card for trying themes on the live view. Left and Right change the theme, Up and Down the mode,
 * Enter keeps the choice, and Escape restores what was set when the card opened.
 */
export function ThemeSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { preferences, update, dark } = usePreferences()
  const original = useRef<Pick<Preferences, "colorTheme" | "theme">>(undefined)
  const index = Math.max(0, colorThemes.findIndex(theme => theme.id === preferences.colorTheme))
  const modeIndex = Math.max(0, modes.findIndex(mode => mode.value === preferences.theme))
  const current = colorThemes[index]

  useEffect(() => {
    if (open) original.current = { colorTheme: preferences.colorTheme, theme: preferences.theme }
  }, [open])

  const handleKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const field = event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable='true']")
    if (field) return
    const step = (list: readonly unknown[], from: number, delta: number) => (from + delta + list.length) % list.length
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") update({ colorTheme: colorThemes[step(colorThemes, index, event.key === "ArrowRight" ? 1 : -1)].id })
    else if (event.key === "ArrowUp" || event.key === "ArrowDown") update({ theme: modes[step(modes, modeIndex, event.key === "ArrowDown" ? 1 : -1)].value })
    else if (event.key === "Enter") onClose()
    else if (event.key === "Escape") { if (original.current) update(original.current); onClose() }
    else return
    event.preventDefault(); event.stopPropagation()
  })
  useEffect(() => {
    if (!open) return
    window.addEventListener("keydown", handleKey, true)
    return () => window.removeEventListener("keydown", handleKey, true)
  }, [open])

  if (!open) return null
  const choose = (colorTheme: Preferences["colorTheme"]) => update({ colorTheme })
  return <div role="dialog" aria-label="Change theme" className="fixed start-1/2 bottom-6 z-[70] grid w-[min(620px,calc(100vw-2rem))] -translate-x-1/2 gap-3 rounded-2xl border border-border/30 bg-popover p-3 text-popover-foreground shadow-[0_14px_40px_rgb(0_0_0/.2)] motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-3">
    <div className="flex items-center gap-1.5">
      <IconButton label="Previous theme" onClick={() => choose(colorThemes[(index + colorThemes.length - 1) % colorThemes.length].id)}><Icon icon={ArrowLeft01Icon} /></IconButton>
      <RadioGroup.Root aria-label="Color theme" orientation="horizontal" value={current.id} onValueChange={choose} className="flex min-w-0 flex-1 justify-center gap-1.5 overflow-x-auto p-1">
        {colorThemes.map(theme => {
          const t = theme[dark ? "dark" : "light"]
          return <RadioGroup.Item key={theme.id} value={theme.id} aria-label={theme.name} title={theme.name}
            className="relative flex h-9 w-12 shrink-0 cursor-pointer overflow-hidden rounded-lg border outline-offset-2 transition-transform focus-visible:outline-2 focus-visible:outline-ring data-[state=checked]:scale-110 data-[state=checked]:outline-2 data-[state=checked]:outline-foreground motion-reduce:transition-none"
            style={{ background: t.background, borderColor: t.border }}>
            <span className="w-[30%]" style={{ background: t.sidebar }} />
            <span className="absolute end-1.5 top-1.5 h-1.5 w-4 rounded-full" style={{ background: t.accent }} />
            <span className="absolute end-1.5 bottom-1.5 size-2.5 rounded-full" style={{ background: t.primary }} />
          </RadioGroup.Item>
        })}
      </RadioGroup.Root>
      <IconButton label="Next theme" onClick={() => choose(colorThemes[(index + 1) % colorThemes.length].id)}><Icon icon={ArrowRight01Icon} /></IconButton>
    </div>
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1" role="status">
        <p className="truncate font-medium">{current.name} <span className="font-normal text-muted-foreground tabular-nums">{index + 1} / {colorThemes.length}</span></p>
        <p className="truncate text-[12px] text-muted-foreground">{current.description}</p>
      </div>
      <RadioGroup.Root className="inline-flex gap-0.5 rounded-lg border bg-muted p-[3px]" aria-label="Mode" orientation="horizontal" value={preferences.theme}
        onValueChange={theme => update({ theme: theme as Preferences["theme"] })}>
        {modes.map(({ value, label, icon }) => <RadioGroup.Item className="grid h-7 w-8 cursor-pointer place-items-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring data-[state=checked]:bg-card data-[state=checked]:text-foreground data-[state=checked]:shadow-[0_1px_2px_rgb(0_0_0/.1)]" key={value} value={value} aria-label={label} title={label}>
          <Icon icon={icon} size={16} />
        </RadioGroup.Item>)}
      </RadioGroup.Root>
      <Button size="sm" onClick={onClose}>Done</Button>
    </div>
    <p className="text-[11px] text-muted-foreground" aria-hidden="true">← → theme · ↑ ↓ mode · ↵ keep · esc cancel</p>
  </div>
}
