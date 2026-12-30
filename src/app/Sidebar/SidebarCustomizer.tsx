import { ArrowLeft01Icon, ArrowRight01Icon, DragDropVerticalIcon } from "@hugeicons/core-free-icons"
import { AnimatePresence, LayoutGroup, MotionConfig, motion } from "motion/react"
import { RadioGroup } from "radix-ui"
import { useRef, useState, type KeyboardEvent } from "react"
import { createPortal } from "react-dom"
import { AgentIcon } from "@/components/AgentIcon"
import { DeviceIcon } from "@/components/DeviceIcon"
import { IconButton } from "@/components/IconButton"
import { FieldDescription, FieldGroup, FieldTitle } from "@/components/ui/field"
import { Icon } from "@/components/ui/icon"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { SettingRow } from "@/features/Settings/components/SettingRow"
import { DiffCounts, prColor, prIcons } from "@/features/Workbench"
import { cn } from "@/lib/utils"
import { usePreferences } from "@/shared/PreferencesProvider"
import type { ProviderKind } from "@/shared/runtime"
import {
  acceptsElement, activeSidebarLayout, isFixedElement, moveElement, moveRow, sidebarRows, sidebarSlots, slotOf,
  type SidebarDeviceDisplay, type SidebarDeviceLabel, type SidebarElement, type SidebarRow, type SidebarRowLayout, type SidebarSlot,
} from "@/shared/sidebarLayout"
import { ActivityRowText, sidebarTrailingClass, sidebarTrailingLineClass } from "./ActivityRowText"
import { acceptsItem, isSidebarRow, useSidebarLayoutDrag } from "./useSidebarLayoutDrag"

const elementLabels: Record<SidebarElement, string> = {
  title: "Title", project: "Project", preview: "Message preview", agentIcon: "Agent", model: "Model", device: "Device", branch: "Branch",
  prStatus: "Pull request", diffCounts: "Line changes", timestamp: "Time",
}
const slotLabels: Record<SidebarSlot, string> = { lead: "Row 1", context: "Row 2", meta: "Row 3", trailing: "Right", hidden: "Hidden" }

const previewScale = 1.4
// Motion measures on screen, but the preview's elements move in unscaled coordinates.
const unscalePoint = ({ x, y }: { x: number; y: number }) => ({ x: x / previewScale, y: y / previewScale })
const layoutTransition = { duration: 0.18, ease: [0.23, 1, 0.32, 1] } as const

const segmentedGroup = "inline-flex gap-0.5 rounded-lg border bg-muted p-[3px]"
const segmentedItem = "h-7 cursor-pointer rounded-sm px-3 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-muted-foreground data-[state=checked]:bg-card data-[state=checked]:text-foreground data-[state=checked]:shadow-[0_1px_2px_rgb(0_0_0/.1)]"

/** The project and model open behind Settings, so the preview looks like the user's own chats. */
export type SidebarSample = { project?: string; agent?: ProviderKind; agentId?: string; model?: string }

function SampleElement({ element, layout, sample }: { element: SidebarElement; layout: SidebarRowLayout; sample: SidebarSample }) {
  switch (element) {
    case "title": return "Fix SSH tunnel reconnect"
    case "project": return <span>{sample.project ?? "My project"}</span>
    case "preview": return <span>Review 3 changed files</span>
    case "agentIcon": return <AgentIcon agent={sample.agent ?? "claude"} identity={sample.agentId} size={13} />
    case "model": return <span>{sample.model ?? "Model"}</span>
    case "device": return <span className="inline-flex items-center gap-1">
      <DeviceIcon kind="server" size={12} className="size-3 shrink-0" />
      {layout.deviceLabel === "name" && <span>linux-dev</span>}
    </span>
    case "branch": return <span>fix/tunnel</span>
    case "prStatus": return <Icon icon={prIcons.open} size={13} className={cn("size-3.5", prColor("open"))} />
    case "diffCounts": return <DiffCounts additions={19} deletions={4} compact />
    case "timestamp": return <span className="tabular-nums">14m</span>
  }
}

export function SidebarCustomizer({ sample }: { sample: SidebarSample }) {
  const { preferences, update } = usePreferences()
  const view = preferences.sidebarView
  const saved = activeSidebarLayout(preferences.sidebarLayout)
  const [selected, setSelected] = useState<SidebarElement | null>(null)
  const [announcement, setAnnouncement] = useState("")
  const editor = useRef<HTMLDivElement>(null)
  const { drag, startDrag, x, y } = useSidebarLayoutDrag(saved, (next, item) => {
    change(() => next)
    if (item.element) {
      setSelected(item.element)
      setAnnouncement(`${elementLabels[item.element]} moved to ${slotLabels[slotOf(next, item.element)]}`)
    }
  })
  const layout = drag?.layout ?? saved
  const dragged = drag?.item
  const draggedLabel = dragged && (dragged.element ? elementLabels[dragged.element]
    : saved[dragged.row].map(element => elementLabels[element]).join(" · ") || "Empty row")

  /** Editing the default layout starts a custom one from it. */
  function change(next: (current: SidebarRowLayout) => SidebarRowLayout) {
    update(({ sidebarLayout }) => ({ sidebarLayout: { ...next(activeSidebarLayout(sidebarLayout)), useDefault: false } }))
  }

  function move(element: SidebarElement, slot: SidebarSlot, index: number) {
    if (!acceptsElement(slot, element)) return
    change(current => moveElement(current, element, slot, index))
    setAnnouncement(`${elementLabels[element]} moved to ${slotLabels[slot]}`)
  }

  function moveRowByKey(event: KeyboardEvent, row: SidebarRow) {
    const to = sidebarRows[sidebarRows.indexOf(row) + (event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : NaN)]
    if (!to) return
    event.preventDefault()
    change(current => moveRow(current, row, to))
    setAnnouncement(`${slotLabels[row]} moved to ${slotLabels[to]}`)
    editor.current?.querySelector<HTMLElement>(`[data-sidebar-grip="${to}"]`)?.focus()
  }

  const toggle = (element: SidebarElement) => setSelected(current => current === element ? null : element)

  const chip = (element: SidebarElement, slot: SidebarSlot) => isFixedElement(element) ? (
    <motion.span key={element} layout="position" layoutId={element} layoutDependency={layout} data-sidebar-element={element}
      className="inline-flex h-7 shrink-0 items-center rounded-md bg-muted px-2 text-[length:12px] text-muted-foreground">{elementLabels[element]}</motion.span>
  ) : (
    <motion.button key={element} type="button" layout="position" layoutId={element} layoutDependency={layout} data-sidebar-element={element}
      aria-pressed={selected === element} aria-label={`${elementLabels[element]}, ${slotLabels[slot]}`} onClick={() => toggle(element)}
      className={cn(
        "inline-flex h-7 shrink-0 cursor-grab items-center gap-1.5 rounded-md border border-border/50 bg-card px-2 text-[length:12px] text-foreground transition-colors motion-reduce:transition-none",
        "hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
        selected === element && "border-primary",
        dragged?.element === element && "border-dashed border-primary bg-primary/10 text-transparent *:invisible",
      )}>
      <Icon icon={DragDropVerticalIcon} size={12} className="size-3 shrink-0 text-muted-foreground" />
      <span>{elementLabels[element]}</span>
    </motion.button>
  )

  const sampleNode = (element: SidebarElement) => (
    <motion.span key={element} layout="position" layoutId={element} layoutDependency={layout} data-sidebar-element={element} onClick={isFixedElement(element) ? undefined : () => toggle(element)}
      className={cn("inline-flex shrink-0 items-center rounded-sm", !isFixedElement(element) && "cursor-grab hover:bg-primary/15", (selected === element || dragged?.element === element) && "bg-primary/20")}>
      <SampleElement element={element} layout={layout} sample={sample} />
    </motion.span>
  )
  const sampleRow = (slot: SidebarSlot) => layout[slot].map(element => ({ element, node: sampleNode(element) }))
  const trailingRest = layout.trailing.filter(element => element !== "timestamp")
  const selectedSlot = selected && slotOf(layout, selected)
  const selectedIndex = selected && selectedSlot ? layout[selectedSlot].indexOf(selected) : -1

  return <FieldGroup className="gap-0 rounded-lg border bg-(--settings-surface)">
    <SettingRow title="Layout" description="Project and Activity show the same rows. Changing anything below starts a custom layout.">
      <RadioGroup.Root aria-label="Sidebar row layout" orientation="horizontal" value={preferences.sidebarLayout.useDefault ? "default" : "custom"} className={segmentedGroup}
        onValueChange={next => update(({ sidebarLayout }) => ({ sidebarLayout: { ...sidebarLayout, useDefault: next === "default" } }))}>
        <RadioGroup.Item value="default" className={segmentedItem}>Default</RadioGroup.Item>
        <RadioGroup.Item value="custom" className={segmentedItem}>Custom</RadioGroup.Item>
      </RadioGroup.Root>
    </SettingRow>
    <SettingRow id="sidebar-device" title="Device badge" description="Show the computer on every chat, or only on chats from another computer.">
      <Select value={layout.device} disabled={slotOf(layout, "device") === "hidden"} onValueChange={device => change(current => ({ ...current, device: device as SidebarDeviceDisplay }))}>
        <SelectTrigger id="sidebar-device" className="min-w-[120px]"><SelectValue /></SelectTrigger>
        <SelectContent position="popper">
          <SelectGroup>
            <SelectItem value="remote">Remote only</SelectItem>
            <SelectItem value="always">Always</SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>
    </SettingRow>
    <SettingRow id="sidebar-device-label" title="Device label" description="Show the computer’s icon alone or with its name.">
      <Select value={layout.deviceLabel} disabled={slotOf(layout, "device") === "hidden"} onValueChange={label => change(current => ({ ...current, deviceLabel: label as SidebarDeviceLabel }))}>
        <SelectTrigger id="sidebar-device-label" className="min-w-[120px]"><SelectValue /></SelectTrigger>
        <SelectContent position="popper">
          <SelectGroup>
            <SelectItem value="icon">Icon only</SelectItem>
            <SelectItem value="name">Icon and name</SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>
    </SettingRow>

    <MotionConfig reducedMotion="user" transition={layoutTransition}>
    <div ref={editor} data-setting-row data-sidebar-dragging={dragged ? "" : undefined} onPointerDown={startDrag}
      className="flex flex-col gap-3 border-t px-4 py-3 select-none data-sidebar-dragging:**:cursor-grabbing! data-sidebar-dragging:**:data-sidebar-element:pointer-events-none">
      <div className="flex flex-col gap-1">
        <FieldTitle>Row elements</FieldTitle>
        <FieldDescription className="max-w-[64ch]">Drag an element or a whole row, in the preview or in the list. The right column is fixed, except that line changes can move in and out. The title and the running and attention cues always show. Grouped by project, only pinned and temporary chats show the project name. Line changes count uncommitted work and hide once the pull request merges.</FieldDescription>
      </div>

      {/* The card keeps the default sidebar width, enlarged, so text fades where it would in the sidebar. */}
      <div data-sidebar-surface className="flex h-44 items-center justify-center overflow-hidden rounded-lg border border-border/30 bg-background">
        <MotionConfig transformPagePoint={unscalePoint}>
          <LayoutGroup id="sidebar-preview">
            {/* Outer radius (14px) = row radius (8px) + padding (6px). */}
            <div aria-label="Sidebar row preview" role="group" style={{ scale: previewScale }} className="w-64 shrink-0 rounded-[14px] border border-border/30 bg-sidebar p-1.5 text-sidebar-foreground">
              <div className="px-2 py-1 text-[11px] font-medium text-muted-foreground">{view === "project" ? "Pinned" : "Working"}</div>
              <div className="flex min-h-[30px] items-center gap-2 rounded-lg bg-sidebar-accent px-[9px] py-1.5 text-[13px] leading-[1.3] font-medium text-sidebar-accent-foreground">
                <ActivityRowText dropRows rows={sidebarRows.map(sampleRow)} />
                <span data-sidebar-slot="trailing" className={cn(sidebarTrailingClass, "self-stretch", !layout.trailing.length && "hidden in-data-sidebar-dragging:flex")}>
                  {layout.trailing.includes("timestamp") && <span className={sidebarTrailingLineClass}>{sampleNode("timestamp")}</span>}
                  {trailingRest.length > 0 && <span className={sidebarTrailingLineClass}>{trailingRest.map(sampleNode)}</span>}
                  {!layout.trailing.length && <span className="min-h-4 w-8 rounded-sm border border-dashed border-primary/50" />}
                </span>
              </div>
            </div>
          </LayoutGroup>
        </MotionConfig>
      </div>

      <LayoutGroup id="sidebar-lanes">
        <div data-sidebar-surface className="flex flex-col gap-1.5">
          {sidebarSlots.map(slot => <div key={slot} data-sidebar-slot={slot} role="group" aria-label={slotLabels[slot]}
            data-drop-target={(dragged && (dragged.element ? layout[slot].includes(dragged.element) : layout[slot] === saved[dragged.row])) || undefined}
            data-refused={(dragged && !acceptsItem(slot, dragged)) || undefined}
            className={cn("flex min-h-11 items-center gap-3 rounded-lg border border-border/30 px-3 py-1.5 transition-[background-color,border-color,opacity] motion-reduce:transition-none data-drop-target:border-primary/60 data-drop-target:bg-primary/5 data-refused:opacity-40",
              isSidebarRow(slot) && "cursor-grab hover:border-border")}>
            {isSidebarRow(slot)
              ? <button type="button" data-sidebar-grip={slot} aria-label={`Move ${slotLabels[slot]} with the up and down arrow keys`} onKeyDown={event => moveRowByKey(event, slot)}
                className="-ms-1 flex w-16 shrink-0 cursor-grab items-center gap-1 rounded-sm text-[length:12px] font-medium text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                <Icon icon={DragDropVerticalIcon} size={12} className="size-3 shrink-0" />{slotLabels[slot]}
              </button>
              : <span className="-ms-1 w-16 shrink-0 ps-4 text-[length:12px] font-medium text-muted-foreground">{slotLabels[slot]}</span>}
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
              {layout[slot].map(element => chip(element, slot))}
              {layout[slot].length === 0 && <span className="text-[length:12px] text-muted-foreground">{slot === "hidden" ? "Nothing hidden" : "Empty"}</span>}
            </div>
          </div>)}
        </div>
      </LayoutGroup>

      <div className="flex min-h-9 flex-wrap items-center gap-2">
        {selected && selectedSlot ? <>
          <span className="text-[length:12px] font-medium text-muted-foreground">{elementLabels[selected]}</span>
          <RadioGroup.Root aria-label={`${elementLabels[selected]} placement`} orientation="horizontal" value={selectedSlot} className={segmentedGroup}
            onValueChange={slot => move(selected, slot as SidebarSlot, Infinity)}>
            {sidebarSlots.map(slot => <RadioGroup.Item key={slot} value={slot} disabled={!acceptsElement(slot, selected)} className={cn(segmentedItem, "px-2.5")}>
              {slotLabels[slot]}
            </RadioGroup.Item>)}
          </RadioGroup.Root>
          {selectedSlot !== "hidden" && <div className="flex">
            <IconButton label={`Move ${elementLabels[selected]} earlier`} title="Move earlier" disabled={selectedIndex <= 0}
              onClick={() => move(selected, selectedSlot, selectedIndex - 1)}><Icon icon={ArrowLeft01Icon} size={14} className="rtl:-scale-x-100" /></IconButton>
            <IconButton label={`Move ${elementLabels[selected]} later`} title="Move later" disabled={selectedIndex >= layout[selectedSlot].length - 1}
              onClick={() => move(selected, selectedSlot, selectedIndex + 1)}><Icon icon={ArrowRight01Icon} size={14} className="rtl:-scale-x-100" /></IconButton>
          </div>}
        </> : <p className="text-[length:12px] text-muted-foreground">Select an element to move it with buttons or the keyboard.</p>}
      </div>
      <p aria-live="polite" className="sr-only">{announcement}</p>
    </div>
    {createPortal(<AnimatePresence>
      {dragged && <motion.div key="sidebar-drag" aria-hidden="true" style={{ x, y }} exit={{ opacity: 0 }} className="pointer-events-none fixed top-0 left-0 z-50">
        <div className="flex h-7 max-w-80 -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 rounded-md border border-primary bg-card px-2 text-[length:12px] text-foreground shadow-lg">
          <Icon icon={DragDropVerticalIcon} size={12} className="size-3 shrink-0 text-muted-foreground" />
          <span className="truncate">{draggedLabel}</span>
        </div>
      </motion.div>}
    </AnimatePresence>, document.body)}
    </MotionConfig>
  </FieldGroup>
}
