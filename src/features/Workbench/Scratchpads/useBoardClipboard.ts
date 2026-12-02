import { useEffect, type RefObject } from "react"

type BoardClipboardRequest = { action: "copy" | "target" | "paste"; board?: string; text?: string; image?: string }
type BoardSelection = { selected: Set<string>; text: string }

export function editableTarget(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
}

export function useBoardClipboard(
  wrapper: RefObject<HTMLDivElement | null>,
  boardKey: string,
  copy: () => BoardSelection | undefined,
  cut: (selection: Set<string>) => void,
  paste: (text: string, files: File[]) => void,
) {
  useEffect(() => {
    const ownsClipboard = () => {
      const focus = document.activeElement
      if (!focus || !wrapper.current?.contains(focus) || editableTarget(focus) || focus.closest("[data-board-agent-view]")) return false
      const selection = window.getSelection()
      return !selection || selection.isCollapsed || !wrapper.current.contains(selection.anchorNode)
    }

    const onClipboard = (event: ClipboardEvent) => {
      const data = event.clipboardData
      if (event.defaultPrevented || !data || !ownsClipboard() || editableTarget(event.target)) return
      if (event.type === "paste") {
        const files = Array.from(data.files)
        if (!files.length) for (const item of data.items) {
          const file = item.kind === "file" ? item.getAsFile() : null
          if (file) files.push(file)
        }
        const text = data.getData("text/plain")
        if (!files.length && !text.trim()) return
        event.preventDefault()
        paste(text, files)
        return
      }
      const selection = copy()
      if (!selection) return
      data.setData("text/plain", selection.text)
      event.preventDefault()
      if (event.type === "cut") cut(selection.selected)
    }

    const onNativeClipboard = (event: Event) => {
      if (!ownsClipboard()) return
      const request = (event as CustomEvent<BoardClipboardRequest>).detail
      if (request.action === "copy") request.text = copy()?.text
      if (request.action === "target") request.board = boardKey
      if (request.action === "paste" && request.board === boardKey) {
        const files = request.image
          ? [new File([Uint8Array.from(atob(request.image), char => char.charCodeAt(0))], "Clipboard.png", { type: "image/png" })]
          : []
        paste(request.text ?? "", files)
      }
    }

    document.addEventListener("copy", onClipboard, true)
    document.addEventListener("cut", onClipboard, true)
    document.addEventListener("paste", onClipboard, true)
    window.addEventListener("helios-board-clipboard", onNativeClipboard)
    return () => {
      document.removeEventListener("copy", onClipboard, true)
      document.removeEventListener("cut", onClipboard, true)
      document.removeEventListener("paste", onClipboard, true)
      window.removeEventListener("helios-board-clipboard", onNativeClipboard)
    }
  }, [boardKey, copy, cut, paste, wrapper])
}
