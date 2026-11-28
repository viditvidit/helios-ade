import { memo, useEffect, useSyncExternalStore } from "react"
import { PuzzleIcon } from "@hugeicons/core-free-icons"
import { cn } from "cn"
import { Icon } from "@/components/ui/icon"
import { AppBrandLogo, appBrand } from "@/components/AppBrandLogo"
import type { HubClient } from "../client"

const logos = new Map<string, string | null>()
const inflight = new Set<string>()
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
const changed = () => { for (const listener of listeners) listener() }

/** Requests every missing logo in one batch, then picks up the ones the hub is still fetching. */
async function requestLogos(client: HubClient, slugs: string[], attempt = 0) {
  const missing = [...new Set(slugs)].filter(slug => !logos.has(slug) && !inflight.has(slug) && !appBrand(slug))
  if (!missing.length) return
  for (const slug of missing) inflight.add(slug)
  let pending: string[] = []
  try {
    for (let index = 0; index < missing.length; index += 200) {
      const result = await client.api<{ logos: Record<string, string | null>; pending: string[] }>("/apps/logos", { slugs: missing.slice(index, index + 200) })
      for (const [slug, logo] of Object.entries(result.logos)) logos.set(slug, logo)
      pending.push(...result.pending)
    }
  } catch { pending = [] } finally { for (const slug of missing) inflight.delete(slug) }
  changed()
  if (pending.length && attempt < 15) setTimeout(() => void requestLogos(client, pending, attempt + 1), 1200)
}

/** Loads logos for the rendered rows. Each logo re-renders on its own when it arrives. */
export function useAppLogos(client: HubClient, slugs: readonly string[]) {
  const key = slugs.join(" ")
  useEffect(() => { if (key) void requestLogos(client, key.split(" ")) }, [client, key])
}

/** Brand logo from SVGL, then the Composio catalog logo cached by the hub, then a puzzle piece, like Atom. */
export const AppLogo = memo(function AppLogo({ slug, name, className }: { slug: string; name: string; className?: string }) {
  const branded = Boolean(appBrand(slug, name))
  const image = useSyncExternalStore(subscribe, () => branded ? undefined : logos.get(slug) ?? undefined)
  return <span aria-hidden className={cn("inline-flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-xl p-2", className)}>
    {branded ? <AppBrandLogo slug={slug} name={name} />
      : image ? <img src={image} alt="" decoding="async" className="size-full object-contain" />
      : <Icon icon={PuzzleIcon} className="size-full p-0.5 text-muted-foreground" />}
  </span>
})
