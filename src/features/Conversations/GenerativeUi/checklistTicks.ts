const storageKey = "helios:checklist-ticks"

/** Checklist items the user ticked or unticked on this desktop, by run and label. */
export function readTicks(): Record<string, boolean> {
  try { return JSON.parse(localStorage.getItem(storageKey) ?? "{}") ?? {} } catch { return {} }
}

/** Saves one item as the newest entry. The oldest beyond 1,000 are dropped, so the list cannot fill local storage. */
export function saveTick(id: string, done: boolean) {
  const { [id]: _previous, ...others } = readTicks()
  try { localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries([...Object.entries(others), [id, done] as const].slice(-1000)))) }
  catch { /* Keep the tick in this view. */ }
}
