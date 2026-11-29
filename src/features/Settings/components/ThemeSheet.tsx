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
  return <div role="dialog" aria-label="Change theme" className="fixed start-1/2 bottom-6 z-[70] grid w-[min(460px,calc(100vw-2rem))] -translate-x-1/2 gap-2 rounded-2xl border border-border/30 bg-popover px-3 py-2.5 text-popover-foreground shadow-[0_8px_24px_rgb(0_0_0/.12)] motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-3">
    <div className="flex items-center gap-1">
      <IconButton label="Previous theme" onClick={() => choose(colorThemes[(index + colorThemes.length - 1) % colorThemes.length].id)}><Icon icon={ArrowLeft01Icon} /></IconButton>
      <div className="min-w-0 flex-1 text-center" role="status">
        <p className="truncate font-medium">{current.name} <span className="font-normal text-muted-foreground tabular-nums">{index + 1} / {colorThemes.length}</span></p>
        <p className="truncate text-[12px] text-muted-foreground">{current.description}</p>
      </div>
      <IconButton label="Next theme" onClick={() => choose(colorThemes[(index + 1) % colorThemes.length].id)}><Icon icon={ArrowRight01Icon} /></IconButton>
    </div>
    <RadioGroup.Root aria-label="Color theme" orientation="horizontal" value={current.id} onValueChange={choose} className="flex justify-center gap-3 p-1.5">
      {colorThemes.map(theme => {
        const t = theme[dark ? "dark" : "light"]
        return <RadioGroup.Item key={theme.id} value={theme.id} aria-label={theme.name} title={theme.name}
          className="size-4 shrink-0 cursor-pointer rounded-full border border-border outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring data-[state=checked]:outline-2 data-[state=checked]:outline-foreground"
          style={{ background: `linear-gradient(135deg, ${t.background} 50%, ${t.primary} 50%)` }} />
      })}
    </RadioGroup.Root>
    <div className="flex items-center justify-between">
      <RadioGroup.Root className="inline-flex gap-1" aria-label="Mode" orientation="horizontal" value={preferences.theme}
        onValueChange={theme => update({ theme: theme as Preferences["theme"] })}>
        {modes.map(({ value, label, icon }) => <RadioGroup.Item className="grid size-7 cursor-pointer place-items-center rounded-md text-muted-foreground/60 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring data-[state=checked]:text-foreground" key={value} value={value} aria-label={label} title={label}>
          <Icon icon={icon} size={16} />
        </RadioGroup.Item>)}
      </RadioGroup.Root>
      <Button size="xs" variant="outline" onClick={onClose}>Done</Button>
    </div>
    <p className="text-center text-[11px] text-muted-foreground" aria-hidden="true">← → theme · ↑ ↓ mode · ↵ keep · esc cancel</p>
  </div>
}
