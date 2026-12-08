/**
 * Local storage that several Helios windows save to. Each window writes only the top-level entries it changed
 * onto what the others last saved, and adopts their saves through the `storage` event.
 */

/** Saves `next` and returns the stored value, which includes other windows' entries that `next` left unchanged. */
export function saveShared<T extends object>(key: string, previous: T | undefined, next: T, read: () => T): T {
  if (!previous) {
    localStorage.setItem(key, JSON.stringify(next))
    return next
  }
  const merged = { ...read() } as Record<string, unknown>
  const before = previous as Record<string, unknown>, after = next as Record<string, unknown>
  for (const field of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (before[field] === after[field]) continue
    if (field in after) merged[field] = after[field]
    else delete merged[field]
  }
  localStorage.setItem(key, JSON.stringify(merged))
  return JSON.stringify(merged) === JSON.stringify(next) ? next : merged as T
}

/** Calls `changed` when another window saves `key`. */
export function watchShared(key: string, changed: () => void) {
  const listener = (event: StorageEvent) => { if (event.key === key) changed() }
  window.addEventListener("storage", listener)
  return () => window.removeEventListener("storage", listener)
}
