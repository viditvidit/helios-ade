import { useRef, type PointerEvent } from "react"
import { RotateRightIcon, SquareLock01Icon, SquareUnlock01Icon } from "@hugeicons/core-free-icons"
import { IconButton } from "@/components/IconButton"
import { Icon } from "@/components/ui/icon"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

const presets: [string, number, number][] = [
  ["iPhone SE", 375, 667], ["iPhone 12 Pro", 390, 844], ["iPhone 14 Pro Max", 430, 932],
  ["Pixel 7", 412, 915], ["iPad Mini", 768, 1024], ["iPad Pro", 1024, 1366],
  ["Laptop", 1366, 768], ["Desktop", 1920, 1080],
]

type Size = { width: number; height: number }
export type Device = { visible: boolean; size?: Size; ratio?: number; preset?: string }
type Props = { device: Device; change: (value: Device) => void; available: Size }

export function fitDevice(device: Device, available: Size) {
  const width = Math.max(1, available.width - 24)
  const height = Math.max(1, available.height - 24)
  const size = device.size ?? { width, height }
  const scale = Math.min(1, width / size.width, height / size.height)
  const w = Math.max(1, Math.floor(size.width * scale))
  const h = Math.max(1, Math.floor(size.height * scale))
  const frame = { width: w, height: h, left: Math.floor((available.width - w) / 2), top: Math.floor((available.height - h) / 2) }
  return { size, scale, frame }
}

function resize(device: Device, width: number, height: number, byHeight = false): Device {
  const ratio = device.ratio
  const clamp = (value: number) => Math.min(4096, Math.max(100, Math.round(value)))
  if (ratio) {
    width = Math.max(100, 100 * ratio, Math.min(4096, 4096 * ratio, byHeight ? height * ratio : width))
    height = width / ratio
  }
  return { ...device, preset: undefined, size: { width: clamp(width), height: clamp(height) } }
}

export function DeviceToolbar({ device, change, available }: Props) {
  const { size, scale } = fitDevice(device, available)
  const { width, height } = size
  const lock = device.ratio ? "Unlock aspect ratio" : "Lock aspect ratio"
  function dimension(axis: keyof Size) {
    return <input key={axis + size[axis]} type="number" min={100} max={4096} defaultValue={size[axis]} aria-label={"Viewport " + axis}
      className="h-6 w-12 rounded-md border bg-transparent text-center tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
      onKeyDown={event => {
        if (event.key === "Escape") event.currentTarget.value = String(size[axis])
        if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur()
      }} onBlur={event => {
        const value = event.currentTarget.valueAsNumber
        event.currentTarget.value = String(size[axis])
        if (Number.isFinite(value) && value !== size[axis]) change(axis === "width"
          ? resize(device, value, height) : resize(device, width, value, true))
      }} />
  }
  return <div role="group" aria-label="Device toolbar" className="flex flex-wrap items-center justify-center gap-1 border-t border-border/30 bg-muted/30 px-1 py-1 text-xs">
    <Select value={device.size ? device.preset ?? "Custom" : "Responsive"} onValueChange={value => {
      const preset = presets.find(([name]) => name === value)
      if (value === "Responsive") return change({ visible: true })
      const next = preset ? { width: preset[1], height: preset[2] } : size
      change({ visible: true, size: next, preset: value, ratio: device.ratio ? next.width / next.height : undefined })
    }}>
      <SelectTrigger size="sm" aria-label="Device preset" className="h-6 max-w-36 text-xs"><SelectValue>{device.size ? device.preset ?? "Custom" : "Responsive"}</SelectValue></SelectTrigger>
      <SelectContent>
        <SelectItem value="Responsive">Responsive</SelectItem>
        {presets.map(([name, w, h]) => <SelectItem key={name} value={name} textValue={name}>{name} · {w} × {h}</SelectItem>)}
        <SelectItem value="Custom">Custom</SelectItem>
      </SelectContent>
    </Select>
    <div className="flex items-center gap-1">{dimension("width")} × {dimension("height")}</div>
    <IconButton size="icon-xs" title={lock} label={lock} aria-pressed={!!device.ratio}
      onClick={() => change({ ...device, size, ratio: device.ratio ? undefined : width / height })}>
      <Icon icon={device.ratio ? SquareLock01Icon : SquareUnlock01Icon} />
    </IconButton>
    <IconButton size="icon-xs" title="Rotate viewport" label="Rotate viewport" onClick={() =>
      change({ ...device, size: { width: height, height: width }, ratio: device.ratio ? 1 / device.ratio : undefined })}>
      <Icon icon={RotateRightIcon} />
    </IconButton>
    <span className="min-w-9 text-center tabular-nums text-muted-foreground" title="Scale to fit">{Math.round(scale * 100)}%</span>
  </div>
}

export function ResizeViewport({ device, change, available }: Props) {
  const { size, scale } = fitDevice(device, available)
  const drag = useRef<{ x: number; y: number; size: Size; scale: number } | null>(null)
  function move(event: PointerEvent<HTMLButtonElement>) {
    const start = drag.current
    if (!start || !event.currentTarget.hasPointerCapture(event.pointerId)) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    change(resize(device, start.size.width + 2 * dx / start.scale, start.size.height + 2 * dy / start.scale, Math.abs(dy) > Math.abs(dx)))
  }
  return <button type="button" aria-label="Resize viewport" title="Drag to resize or use arrow keys"
    className="absolute -right-2.5 -bottom-2.5 size-3 cursor-nwse-resize touch-none rounded-br-md border-r-2 border-b-2 border-muted-foreground hover:border-foreground"
    onPointerDown={event => {
      event.currentTarget.setPointerCapture(event.pointerId)
      drag.current = { x: event.clientX, y: event.clientY, size, scale }
    }} onPointerMove={move} onLostPointerCapture={() => { drag.current = null }}
    onKeyDown={event => {
      const dx = Number(event.key === "ArrowRight") - Number(event.key === "ArrowLeft")
      const dy = Number(event.key === "ArrowDown") - Number(event.key === "ArrowUp")
      if (!dx && !dy) return
      event.preventDefault()
      change(resize(device, size.width + dx, size.height + dy, !!dy))
    }} />
}
