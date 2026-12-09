import { useEffect, useEffectEvent, useRef } from "react"
import { RadioGroup } from "radix-ui"
import { Button } from "@/components/ui/button"
import { colorThemes, type ColorThemeId } from "@/shared/colorThemes"
import { usePreferences, type Preferences } from "@/shared/PreferencesProvider"

/**
 * A floating card for trying themes on the live view. Left and Right change the theme,
 * Enter keeps the choice, and Escape restores what was set when the card opened.
 */
export function ThemeSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { preferences, update, dark, colorThemeId } = usePreferences()
  const original = useRef<Pick<Preferences, "lightColorTheme" | "darkColorTheme">>(undefined)
  const index = colorThemes.findIndex(theme => theme.id === colorThemeId)
  const current = colorThemes[index]
  const setting = dark ? "darkColorTheme" : "lightColorTheme"
  const choose = (theme: ColorThemeId) => update({ [setting]: theme })

  const sheet = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    original.current = { lightColorTheme: preferences.lightColorTheme, darkColorTheme: preferences.darkColorTheme }
    // Take focus so the shortcuts work wherever Spotlight was opened from, and give it back on close.
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : undefined
    sheet.current?.focus({ preventScroll: true })
    return () => { if (previous?.isConnected) previous.focus({ preventScroll: true }) }
  }, [open])

  const handleKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const field = event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable='true']")
    if (field) return
    const step = (list: readonly unknown[], from: number, delta: number) => (from + delta + list.length) % list.length
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") choose(colorThemes[step(colorThemes, index, event.key === "ArrowRight" ? 1 : -1)].id)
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
  return <div ref={sheet} tabIndex={-1} role="dialog" aria-label="Change theme" className="outline-none fixed start-1/2 bottom-6 z-[70] grid w-[min(460px,calc(100vw-2rem))] -translate-x-1/2 gap-2.5 rounded-2xl border border-border/30 bg-popover px-4 py-3 text-popover-foreground shadow-[0_8px_24px_rgb(0_0_0/.12)] motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-3">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0" role="status">
        <p className="truncate font-medium">{current.name} <span className="font-normal text-muted-foreground tabular-nums">· {dark ? "Dark" : "Light"} · {index + 1} / {colorThemes.length}</span></p>
        <p className="truncate text-[12px] text-muted-foreground">{current.description}</p>
      </div>
      <Button size="xs" variant="outline" onClick={onClose}>Done</Button>
    </div>
    <RadioGroup.Root aria-label={dark ? "Dark color theme" : "Light color theme"} orientation="horizontal" value={current.id}
      onValueChange={(value) => choose(value as ColorThemeId)} className="flex flex-wrap gap-x-3 gap-y-2 p-1">
      {colorThemes.map(theme => {
        const t = theme[dark ? "dark" : "light"]
        return <RadioGroup.Item key={theme.id} value={theme.id} aria-label={theme.name} title={theme.name}
          className="size-6 shrink-0 cursor-pointer rounded-full border border-border outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring data-[state=checked]:outline-2 data-[state=checked]:outline-foreground"
          style={{ background: `linear-gradient(135deg, ${t.background} 50%, ${t.primary} 50%)` }} />
      })}
    </RadioGroup.Root>
    <p className="text-center text-[11px] text-muted-foreground" aria-hidden="true">← → theme · ↵ keep · esc cancel</p>
  </div>
}
