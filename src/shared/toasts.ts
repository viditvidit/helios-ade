import { useSyncExternalStore } from "react"

export type ToastTone = "info" | "success" | "warning" | "low"
export type ToastAction = { label: string; run: () => void }
export type Toast = {
  id: string
  tone: ToastTone
  title: string
  description?: string
  actions?: ToastAction[]
  /** Stays until dismissed or acted on instead of closing after a few seconds. */
  persistent?: boolean
}

let toasts: Toast[] = []
const listeners = new Set<() => void>()
const publish = (next: Toast[]) => { toasts = next; listeners.forEach(listener => listener()) }

/** Shows a toast, replacing any visible toast with the same id. */
export function showToast(toast: Omit<Toast, "id"> & { id?: string }) {
  const id = toast.id ?? crypto.randomUUID()
  publish([...toasts.filter(item => item.id !== id), { ...toast, id }])
  return id
}

export function dismissToast(id: string) {
  if (toasts.some(item => item.id === id)) publish(toasts.filter(item => item.id !== id))
}

export function useToasts() {
  return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener) } }, () => toasts)
}
