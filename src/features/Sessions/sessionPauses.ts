// A pause belongs to this open Helios window. The hub keeps the interrupted run receipt.
const inMemory = new Set<string>()
const key = (id: string) => `helios.pause.${id}`

// A reload shares the window session. Quitting Helios creates a new one.
export const desktopStartedAt = (() => {
  const startedAt = Math.floor(performance.timeOrigin)
  try {
    const saved = Number(sessionStorage.getItem("helios.desktopStartedAt"))
    if (Number.isSafeInteger(saved) && saved > 0 && saved <= startedAt) return saved
    sessionStorage.setItem("helios.desktopStartedAt", String(startedAt))
  } catch { /* The renderer launch time is still usable without storage. */ }
  return startedAt
})()

export function pausedThisSession(id: string | undefined) {
  if (!id) return false
  if (inMemory.has(id)) return true
  try { return sessionStorage.getItem(key(id)) === "1" } catch { return false }
}

export function setSessionPause(id: string, paused: boolean) {
  if (paused) inMemory.add(id)
  else inMemory.delete(id)
  try {
    if (paused) sessionStorage.setItem(key(id), "1")
    else sessionStorage.removeItem(key(id))
  } catch {
    // The in-memory marker still survives navigation if storage is unavailable.
  }
}
