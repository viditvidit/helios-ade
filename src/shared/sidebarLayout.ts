export type SidebarView = "project" | "activity"
export type SidebarDeviceDisplay = "remote" | "always"
export type SidebarDeviceLabel = "icon" | "name"
export type SidebarElement = "title" | "project" | "preview" | "agentIcon" | "model" | "device" | "branch" | "prStatus" | "diffCounts" | "timestamp"
/** lead, context, and meta are rows 1 to 3; trailing is the right column, centered against them. An empty row takes no space. */
export type SidebarSlot = "lead" | "context" | "meta" | "trailing" | "hidden"

export type SidebarRow = "lead" | "context" | "meta"

/** One layout for both sidebar views. `useDefault` shows the default layout and keeps the custom one for switching back. */
export type SidebarRowLayout = Record<SidebarSlot, SidebarElement[]> & { device: SidebarDeviceDisplay; deviceLabel: SidebarDeviceLabel; useDefault: boolean }

export const sidebarElements: readonly SidebarElement[] = ["title", "project", "preview", "agentIcon", "model", "device", "branch", "prStatus", "diffCounts", "timestamp"]
export const sidebarSlots: readonly SidebarSlot[] = ["lead", "context", "meta", "trailing", "hidden"]
export const sidebarRows: readonly SidebarRow[] = ["lead", "context", "meta"]

/** The right column's own elements stay there; only line changes move in or out. */
export function isFixedElement(element: SidebarElement) {
  return element === "timestamp" || element === "prStatus"
}

export function acceptsElement(slot: SidebarSlot, element: SidebarElement) {
  if (element === "diffCounts") return true
  if (isFixedElement(element) || slot === "trailing") return isFixedElement(element) && slot === "trailing"
  return element !== "title" || slot !== "hidden"
}

export const defaultSidebarLayout: SidebarRowLayout = {
  lead: ["title"], context: ["project", "preview"], meta: ["device"], trailing: ["timestamp", "prStatus", "diffCounts"],
  hidden: ["agentIcon", "model", "branch"], device: "always", deviceLabel: "name", useDefault: true,
}

/** The layout chat rows show: the default, or the saved custom one. */
export function activeSidebarLayout(saved: SidebarRowLayout): SidebarRowLayout {
  return saved.useDefault ? defaultSidebarLayout : saved
}

export function sameSidebarRowLayout(a: SidebarRowLayout, b: SidebarRowLayout) {
  return a.device === b.device && a.deviceLabel === b.deviceLabel && sidebarSlots.every(slot => a[slot].join() === b[slot].join())
}

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value)

export function normalizeSidebarLayout(saved: unknown, view: SidebarView): SidebarRowLayout {
  if (!isRecord(saved)) return defaultSidebarLayout
  // The views used to keep separate layouts: keep a custom one, preferring the view in use.
  const perView = [saved[view], saved.project, saved.activity].filter(isRecord)
  const row = perView.find(layout => layout.useDefault !== true) ?? perView[0] ?? saved
  if (!sidebarSlots.some(slot => Array.isArray(row[slot]))) return defaultSidebarLayout
  const seen = new Set<SidebarElement>()
  const slots = Object.fromEntries(sidebarSlots.map(slot => [slot, (Array.isArray(row[slot]) ? row[slot] as SidebarElement[] : []).filter(element =>
    sidebarElements.includes(element) && acceptsElement(slot, element) && !seen.has(element) && Boolean(seen.add(element)))])) as Record<SidebarSlot, SidebarElement[]>
  for (const element of sidebarElements) {
    if (!seen.has(element)) slots[element === "title" ? "lead" : isFixedElement(element) ? "trailing" : "hidden"].push(element)
  }
  const layout: SidebarRowLayout = {
    ...slots,
    device: row.device === "remote" ? "remote" : "always",
    deviceLabel: row.deviceLabel === "icon" ? "icon" : "name",
    useDefault: false,
  }
  return { ...layout, useDefault: row.useDefault === true || sameSidebarRowLayout(layout, defaultSidebarLayout) }
}

export function slotOf(layout: SidebarRowLayout, element: SidebarElement): SidebarSlot {
  return sidebarSlots.find(slot => layout[slot].includes(element)) ?? "hidden"
}

/** Moves an element to a position among the slot's other elements. Refused moves return the same layout. */
export function moveElement(layout: SidebarRowLayout, element: SidebarElement, slot: SidebarSlot, index: number): SidebarRowLayout {
  if (!acceptsElement(slot, element)) return layout
  const from = slotOf(layout, element)
  const target = layout[slot].filter(item => item !== element)
  target.splice(Math.max(0, index), 0, element)
  return { ...layout, [from]: layout[from].filter(item => item !== element), [slot]: target }
}

/** Moves a whole row to another row's place and shifts the rows between them. */
export function moveRow(layout: SidebarRowLayout, from: SidebarRow, to: SidebarRow): SidebarRowLayout {
  const rows = sidebarRows.map(row => layout[row])
  rows.splice(sidebarRows.indexOf(to), 0, ...rows.splice(sidebarRows.indexOf(from), 1))
  return { ...layout, lead: rows[0], context: rows[1], meta: rows[2] }
}
