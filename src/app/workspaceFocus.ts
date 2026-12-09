const focusArea = '[data-workspace-focus], [data-slot="settings-page"]'
const focusTargets = ['[data-focus-default], [role="tab"][data-state="active"], [role="textbox"]', 'button:not(:disabled), a[href], [tabindex="0"]']

const remembered = new WeakMap<Element, HTMLElement>()

export function rememberWorkspaceFocus(event: FocusEvent) {
  if (!(event.target instanceof HTMLElement)) return
  const area = event.target.closest(focusArea)
  if (area) remembered.set(area, event.target)
}

export function cycleWorkspaceFocus(from: Element | null, direction: number) {
  const areas = [...document.querySelectorAll<HTMLElement>(focusArea)].filter(area =>
    area.getClientRects().length && !area.closest("[inert]"))
  const previous = from?.closest<HTMLElement>(focusArea)
  const current = previous ? areas.indexOf(previous) : -1
  const index = current < 0 ? direction > 0 ? 0 : areas.length - 1 : (current + direction + areas.length) % areas.length
  const area = areas[index]
  if (!area) return false
  const saved = remembered.get(area)
  const target = saved?.getClientRects().length && !saved.matches(":disabled") ? saved :
    area.matches("[data-focus-default]") ? area :
      focusTargets.flatMap(selector => [...area.querySelectorAll<HTMLElement>(selector)])
        .find(node => node.closest(focusArea) === area && node.getClientRects().length && !node.matches(":disabled"))
  const focus = target ?? area
  focus.focus({ preventScroll: true })
  return true
}

function activeChatWorkspace() {
  return document.querySelector('[data-chat-pane][data-active]:not([inert]) [data-chat-workspace]')
    ?? document.querySelector("[data-chat-workspace]")
}

export function openWorkspacePicker(from: Element | null, picker: "model" | "computer" | "permissions") {
  const chat = from?.closest("[data-chat-workspace]") ?? activeChatWorkspace()
  const trigger = chat?.querySelector<HTMLButtonElement>(`[data-workspace-picker="${picker}"]`)
  if (!trigger || trigger.disabled) return false
  trigger.focus({ preventScroll: true })
  if (picker === "model") trigger.click()
  else trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))
  return true
}

export function findInWorkspace(from: Element | null, previewFocused = false) {
  if (!previewFocused && from?.closest('[data-slot="session-bottom-pane"]')) return false
  const openFind = from?.closest('[data-slot="code-find"]')
  if (openFind && !previewFocused) {
    openFind.querySelector<HTMLInputElement>("input")?.select()
    return true
  }
  const workbench = previewFocused ? document.querySelector('[data-slot="workbench"]') : from?.closest('[data-slot="workbench"]')
  const pane = workbench?.querySelector('[data-slot="workbench-view"][data-state="active"]')
  const chat = from?.closest("[data-chat-workspace]")
  const main = activeChatWorkspace()
  const scope = chat && (!workbench || pane?.contains(chat)) ? chat : pane ?? main
  const button = scope?.querySelector<HTMLButtonElement>("[data-workspace-find]:not(:disabled)")
  if (!button) return false
  if (button.getAttribute("data-state") === "open") {
    scope?.querySelector<HTMLInputElement>('[data-slot="code-find"] input')?.select()
  } else {
    button.click()
  }
  return true
}
