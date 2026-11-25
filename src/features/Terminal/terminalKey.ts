import type { Terminal } from "@xterm/xterm"

const optionKeys: Record<string, string> = {
  // Ctrl+W deletes a word in both Emacs and vi insert mode.
  Backspace: "\x17",
  Delete: "\x1bd",
  ArrowLeft: "\x1bb",
  ArrowRight: "\x1bf",
}

const commandKeys: Record<string, string> = {
  Backspace: "\x15",
  ArrowLeft: "\x01",
  ArrowRight: "\x05",
}

export function terminalKey(event: KeyboardEvent, terminal: Terminal): boolean {
  if (event.shiftKey || event.isComposing) return true
  const command = event.metaKey && !event.ctrlKey
  const key = event.key.toLowerCase()
  if (navigator.platform.startsWith("Mac")) {
    const clear = command && !event.altKey && key === "k"
    const input = event.altKey && !event.metaKey && !event.ctrlKey ? optionKeys[event.key]
      : command && !event.altKey ? commandKeys[event.key] : undefined
    if (clear || input) {
      event.preventDefault()
      if (event.type === "keydown") {
        if (clear) terminal.clear()
        else if (input && !terminal.options.disableStdin) terminal.input(input, true)
      }
      return false
    }
  }
  if (event.altKey) return true
  if (event.key === "," && (event.metaKey || event.ctrlKey)) return false
  if (command && key === "j") return false
  return !(event.key === "`" && event.ctrlKey && !event.metaKey)
}
