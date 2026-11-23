import { createContext, useContext, useEffect, useLayoutEffect, useState, type RefObject } from "react"

// Keep recently visited workbench controls across pane and chat unmounts.
const views = new Map<string, unknown>()

function rememberView(key: string, value: unknown) {
  views.delete(key)
  views.set(key, value)
  if (views.size > 512) views.delete(views.keys().next().value!)
}

export function useWorkbenchViewState<T>(key: string, initial: T) {
  const state = useState<T>(() => views.has(key) ? views.get(key) as T : initial)
  const [value] = state
  useEffect(() => {
    rememberView(key, value)
  }, [key, value])
  return state
}

export const FileViewKey = createContext<string | undefined>(undefined)

export function useFileScroll(ref: RefObject<HTMLElement | null>, view: string) {
  const tab = useContext(FileViewKey)
  useLayoutEffect(() => {
    const node = ref.current
    if (!node || !tab) return
    const key = tab + ":scroll:" + view
    const saved = views.get(key) as { top: number; left: number } | undefined
    if (saved) node.scrollTo(saved.left, saved.top)
    const remember = () => {
      if (node.clientHeight) rememberView(key, { top: node.scrollTop, left: node.scrollLeft })
    }
    node.addEventListener("scroll", remember, { passive: true })
    return () => node.removeEventListener("scroll", remember)
  }, [ref, tab, view])
}
