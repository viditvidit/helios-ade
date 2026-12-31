import { HubUsage } from "@helios/shared/hubUsage"
import type { UsageAccount } from "@helios/shared/usage"

/** Agent usage read through the hub. Readings stay in memory and belong to one paired computer. */
export function createUsage(read: (query: string, timeout: number) => Promise<UsageAccount[]>) {
  const listeners = new Set<() => void>()
  let source: HubUsage

  function reset() {
    const next = new HubUsage(
      (path, timeout) => read(path.slice(path.indexOf("?")), timeout),
      () => Promise.reject(new Error("Sign in on your computer.")),
    )
    // A check still running for the previous computer must not update this one.
    next.subscribe(() => { if (source === next) publish() })
    source = next
    publish()
  }
  function publish() {
    for (const listener of listeners) listener()
  }

  reset()
  return {
    reset,
    snapshot: () => source.getSnapshot(),
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    /** Checks readings older than a minute. */
    check: () => source.refreshStale(),
    refresh(accountId?: string) {
      if (!accountId) source.refresh()
      // Reading one account before the list exists would leave the others out.
      else if (source.getSnapshot().accounts) source.refreshAccount(accountId)
      else source.refreshStale()
    },
  }
}
