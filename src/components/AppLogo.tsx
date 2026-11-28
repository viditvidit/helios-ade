import { memo, useEffect, useSyncExternalStore } from "react"
import { PuzzleIcon } from "@hugeicons/core-free-icons"
import { cn } from "cn"
import { Icon } from "@/components/ui/icon"
import { AppBrandLogo, appBrand, appName } from "@/components/AppBrandLogo"

type Loader = (slugs: string[]) => Promise<{ logos: Record<string, string | null>; pending: string[]; names?: Record<string, string> }>

// One store for every app logo and name, shared by the Apps page, project settings, and mentions.
let loader: Loader | undefined
const logos = new Map<string, string | null>()
const names = new Map<string, string>()
const requested = new Set<string>()
const queue = new Set<string>()
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setTimeout> | undefined
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
const changed = () => { for (const listener of listeners) listener() }

/** The hub supplies logos and names; without it, apps show SVGL logos and readable slugs. */
export function setAppLogoLoader(next: Loader | undefined) {
  loader = next
  requested.clear()
  if (next && queue.size) schedule()
}

/** Records catalog names already loaded elsewhere, so labels need no request. */
export function rememberAppNames(entries: readonly { slug: string; name: string }[]) {
  let updated = false
  for (const { slug, name } of entries) if (names.get(slug) !== name) { names.set(slug, name); updated = true }
  if (updated) changed()
}

function schedule() {
  timer ??= setTimeout(() => { timer = undefined; void flush() }, 16)
}

// Logos that mount in the same frame are requested together, in batches of up to 200.
async function flush(attempt = 0, retry?: string[]) {
  const slugs = retry ?? [...queue]
  if (!retry) queue.clear()
  if (!loader || !slugs.length) return
  const pending: string[] = []
  for (let index = 0; index < slugs.length; index += 200) {
    try {
      const result = await loader(slugs.slice(index, index + 200))
      for (const [slug, logo] of Object.entries(result.logos)) logos.set(slug, logo)
      for (const [slug, name] of Object.entries(result.names ?? {})) names.set(slug, name)
      pending.push(...result.pending)
    } catch { for (const slug of slugs.slice(index, index + 200)) requested.delete(slug) }
  }
  changed()
  // The hub fetches uncached logos in the background; pick them up shortly after.
  if (pending.length && attempt < 15) setTimeout(() => void flush(attempt + 1, pending), 1200)
}

function request(slug: string) {
  if (requested.has(slug)) return
  requested.add(slug)
  queue.add(slug)
  schedule()
}

/** The app's catalog name, falling back to its SVGL name or a readable slug. */
export function useAppName(slug: string) {
  useEffect(() => request(slug), [slug])
  return useSyncExternalStore(subscribe, () => names.get(slug)) ?? appName(slug)
}

/** Brand logo from SVGL, then the Composio catalog logo cached by the hub, then a puzzle piece, as in Atom. */
export const AppLogo = memo(function AppLogo({ slug, name, className }: { slug: string; name?: string; className?: string }) {
  const branded = Boolean(appBrand(slug, name))
  useEffect(() => { if (!branded) request(slug) }, [branded, slug])
  const image = useSyncExternalStore(subscribe, () => branded ? undefined : logos.get(slug) ?? undefined)
  return <span aria-hidden className={cn("inline-flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-xl p-2", className)}>
    {branded ? <AppBrandLogo slug={slug} name={name} />
      : image ? <img src={image} alt="" decoding="async" className="size-full object-contain" />
      : <Icon icon={PuzzleIcon} className="size-full p-0.5 text-muted-foreground" />}
  </span>
})
