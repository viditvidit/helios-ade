import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { CubeIcon, FitToScreenIcon, InformationCircleIcon } from "@hugeicons/core-free-icons"
import { Popover } from "radix-ui"
import { DirectionalLight, GridHelper, HemisphereLight, PerspectiveCamera, Scene, Vector3, WebGLRenderer, type Object3D } from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { useWorkspaceAccess } from "@/features/Hub"
import { useWorkbenchViewState } from "../useWorkbenchViewState"
import { disposeObject, getCachedModel, loadModel, unitSymbols, type LengthUnit, type ParsedModel } from "./modelParse"

type PresetView = "front" | "right" | "top" | "iso"
type ViewName = "fit" | PresetView
type SavedCamera = { position: [number, number, number]; target: [number, number, number]; zUp: boolean }

const presetViews: { name: PresetView; label: string; key: string }[] = [
  { name: "front", label: "Front", key: "1" },
  { name: "right", label: "Right", key: "3" },
  { name: "top", label: "Top", key: "7" },
  { name: "iso", label: "Iso", key: "0" },
]
const assumedUnits: LengthUnit[] = ["millimeter", "centimeter", "meter", "inch"]

// Keep up to four live WebGL contexts across open tabs so switching tabs is instant without exhausting WebKit's limit.
const maxLiveRenderers = 4
const liveRenderers = new Map<string, { active: boolean; suspend: () => void }>()

function claimRendererSlot(tabId: string, active: boolean, suspend: () => void) {
  liveRenderers.delete(tabId)
  liveRenderers.set(tabId, { active, suspend })
  if (liveRenderers.size <= maxLiveRenderers) return
  for (const [id, entry] of liveRenderers) {
    if (liveRenderers.size <= maxLiveRenderers) break
    if (id === tabId || entry.active) continue
    liveRenderers.delete(id)
    entry.suspend()
  }
}

// Directions from the model toward the camera; the small offset keeps Top clear of the orbit pole.
function viewDirection(name: PresetView, zUp: boolean) {
  const [x, y, z] = { front: [0, -1, 0], right: [1, 0, 0], top: [0, -1e-4, 1], iso: [1, -1, 1] }[name]
  return (zUp ? new Vector3(x, y, z) : new Vector3(x, z, -y)).normalize()
}

// Grid step of 1, 2, or 5 × 10ⁿ model units, about ten cells across the footprint.
function gridStep(span: number) {
  const rough = (span || 1) / 10
  const power = 10 ** Math.floor(Math.log10(rough))
  return [1, 2, 5, 10].map(step => step * power).find(step => step >= rough)!
}

// Width, depth, and height follow the file's up axis; the grid spans the footprint.
function measure({ box, zUp }: ParsedModel) {
  const size = box.getSize(new Vector3())
  const [width, depth, height] = zUp ? [size.x, size.y, size.z] : [size.x, size.z, size.y]
  const radius = Math.max(size.length() / 2, 1e-6)
  const step = gridStep(Math.max(width, depth, radius) * 1.4)
  return { box, center: box.getCenter(new Vector3()), width, depth, height, radius, step, divisions: 2 * Math.ceil(Math.max(width, depth, step) * 0.7 / step) }
}

const format = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: value < 10 ? 3 : value < 1000 ? 2 : 1 })

const facePaths: Record<"front" | "right" | "top", string> = {
  top: "M12 3.2L19.5 7.5L12 11.8L4.5 7.5Z",
  front: "M4.5 7.5L12 11.8V20.5L4.5 16.2Z",
  right: "M19.5 7.5L12 11.8V20.5L19.5 16.2Z",
}

function CubeFaceIcon({ face }: { face: "front" | "right" | "top" }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className="size-3.5">
    <path d={facePaths[face]} fill="currentColor" fillOpacity="0.32" stroke="none" />
    <path d="M12 3.2L19.5 7.5V16.2L12 20.5L4.5 16.2V7.5Z" />
    <path d="M4.5 7.5L12 11.8L19.5 7.5M12 11.8V20.5" />
  </svg>
}

type ViewportRuntime = {
  renderer: WebGLRenderer
  scene: Scene
  camera: PerspectiveCamera
  controls: OrbitControls
  renderNow: () => void
  syncSize: () => void
}

export default function ModelViewer({ directory, path, tabId, active, fileStamp, reloadToken }: {
  directory: string; path: string; tabId: string; active: boolean; fileStamp?: string; reloadToken: number
}) {
  const { id: accessId, invoke } = useWorkspaceAccess()
  const cacheKey = `${accessId ?? "local"}\0${directory}\0${path}`
  const host = useRef<HTMLDivElement>(null)
  const runtimeRef = useRef<ViewportRuntime>(undefined)
  const showView = useRef<(name: ViewName) => void>(undefined)
  const [activated, setActivated] = useState(active)
  const [suspended, setSuspended] = useState(false)
  const [model, setModel] = useState<ParsedModel | undefined>(() => active ? getCachedModel(cacheKey, path) : undefined)
  const [error, setError] = useState("")
  const [activeView, setActiveView] = useState<PresetView | undefined>("iso")
  const [infoOpen, setInfoOpen] = useState(false)
  const bounds = useMemo(() => model && measure(model), [model])
  const [assumedUnit, setAssumedUnit] = useWorkbenchViewState<LengthUnit>(tabId + ":model-unit", "millimeter")
  const [savedCamera, setSavedCamera] = useWorkbenchViewState<SavedCamera | undefined>(tabId + ":model-camera", undefined)
  const savedCameraRef = useRef(savedCamera)
  savedCameraRef.current = savedCamera
  const loadedRef = useRef(Boolean(model))
  const lastStamp = useRef(fileStamp)
  const lastReloadToken = useRef(reloadToken)

  useEffect(() => {
    if (!active) return
    setActivated(true)
    setSuspended(false)
    const entry = liveRenderers.get(tabId)
    if (entry) {
      liveRenderers.delete(tabId)
      liveRenderers.set(tabId, { ...entry, active: true })
    }
  }, [active, tabId])

  useEffect(() => {
    const entry = liveRenderers.get(tabId)
    if (entry) entry.active = active
  }, [active, tabId])

  // Load once activated, and refresh silently in the background only on explicit reload or an actual file/branch change.
  useEffect(() => {
    if (!activated) return
    const manualReload = reloadToken !== lastReloadToken.current
    const stampChanged = fileStamp !== undefined && lastStamp.current !== undefined && fileStamp !== lastStamp.current
    if (fileStamp !== undefined) lastStamp.current = fileStamp
    lastReloadToken.current = reloadToken
    const forceReload = manualReload || stampChanged
    if (loadedRef.current && !forceReload) return
    let current = true
    void loadModel(invoke, cacheKey, directory, path, forceReload)
      .then(parsed => {
        if (!current) {
          disposeObject(parsed.object)
          return
        }
        loadedRef.current = true
        setError("")
        setModel(parsed)
      })
      .catch((failure: unknown) => {
        if (current) setError(failure instanceof Error ? failure.message : String(failure))
      })
    return () => { current = false }
  }, [activated, cacheKey, directory, fileStamp, invoke, path, reloadToken])

  // Dispose GPU geometries/materials whenever a model is replaced or this tab unmounts.
  useEffect(() => {
    if (!model) return
    const owned: Object3D = model.object
    return () => { disposeObject(owned) }
  }, [model])

  const hasModel = Boolean(model && bounds)

  // Keep one persistent WebGLRenderer per active/recent tab so reloads and indirect interactions never flicker.
  useLayoutEffect(() => {
    const element = host.current
    if (!activated || suspended || !hasModel || !element) return
    const renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    const canvas = renderer.domElement
    canvas.className = "block size-full outline-none"
    element.prepend(canvas)

    const scene = new Scene()
    const initialWidth = Math.max(1, Math.round(element.clientWidth))
    const initialHeight = Math.max(1, Math.round(element.clientHeight))
    const camera = new PerspectiveCamera(40, initialWidth / initialHeight, 0.1, 1000)
    renderer.setSize(initialWidth, initialHeight, false)
    const light = new DirectionalLight(0xffffff, 1.6)
    light.position.set(0.5, 1, 1)
    camera.add(light)
    scene.add(new HemisphereLight(0xffffff, 0x444444, 1.4), camera)

    const controls = new OrbitControls(camera, canvas)
    let frame = 0
    let lastWidth = initialWidth
    let lastHeight = initialHeight

    const renderNow = () => {
      if (frame) {
        cancelAnimationFrame(frame)
        frame = 0
      }
      renderer.render(scene, camera)
    }
    const scheduleRender = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        renderer.render(scene, camera)
      })
    }
    const syncSize = () => {
      const width = Math.round(element.clientWidth)
      const height = Math.round(element.clientHeight)
      if (!width || !height || (width === lastWidth && height === lastHeight)) return
      lastWidth = width
      lastHeight = height
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      renderNow()
    }
    const clearPreset = () => setActiveView(undefined)
    const persistCamera = () => {
      setSavedCamera({
        position: [camera.position.x, camera.position.y, camera.position.z],
        target: [controls.target.x, controls.target.y, controls.target.z],
        zUp: camera.up.z > 0.5,
      })
    }

    controls.addEventListener("change", scheduleRender)
    controls.addEventListener("start", clearPreset)
    controls.addEventListener("end", persistCamera)
    canvas.addEventListener("webglcontextrestored", renderNow)

    const observer = new ResizeObserver(([{ contentRect: { width, height } }]) => {
      const nextWidth = Math.round(width)
      const nextHeight = Math.round(height)
      if (!nextWidth || !nextHeight || (nextWidth === lastWidth && nextHeight === lastHeight)) return
      lastWidth = nextWidth
      lastHeight = nextHeight
      renderer.setSize(nextWidth, nextHeight, false)
      camera.aspect = nextWidth / nextHeight
      camera.updateProjectionMatrix()
      renderNow()
    })
    observer.observe(element)

    runtimeRef.current = { renderer, scene, camera, controls, renderNow, syncSize }
    claimRendererSlot(tabId, active, () => setSuspended(true))

    return () => {
      if (frame) cancelAnimationFrame(frame)
      observer.disconnect()
      canvas.removeEventListener("webglcontextrestored", renderNow)
      controls.removeEventListener("change", scheduleRender)
      controls.removeEventListener("start", clearPreset)
      controls.removeEventListener("end", persistCamera)
      controls.dispose()
      liveRenderers.delete(tabId)
      runtimeRef.current = undefined
      showView.current = undefined
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    }
  }, [activated, suspended, hasModel, tabId, setSavedCamera])

  // Swap model geometry and grid inside the existing scene without tearing down the WebGL context.
  useLayoutEffect(() => {
    const runtime = runtimeRef.current
    if (!runtime || !model || !bounds) return
    const { scene, camera, controls, renderNow } = runtime
    const { object, zUp } = model
    const { box, center, radius, step, divisions } = bounds

    camera.up.set(0, zUp ? 0 : 1, zUp ? 1 : 0)
    const grid = new GridHelper(divisions * step, divisions, 0x888888, 0x888888)
    for (const material of [grid.material].flat()) Object.assign(material, { transparent: true, opacity: 0.3, depthWrite: false })
    if (zUp) grid.rotateX(Math.PI / 2)
    grid.position.set(center.x, zUp ? center.y : box.min.y, zUp ? box.min.z : center.z)
    grid.matrixAutoUpdate = false
    grid.updateMatrix()
    scene.add(object, grid)

    const fitDistance = () => radius / Math.sin((camera.fov * Math.PI) / 360) * 1.15
    showView.current = name => {
      const distance = fitDistance()
      const direction = name === "fit" ? camera.position.clone().sub(controls.target).normalize() : viewDirection(name, zUp)
      camera.near = distance / 1000
      camera.far = distance * 100
      camera.updateProjectionMatrix()
      controls.target.copy(center)
      camera.position.copy(center).addScaledVector(direction.lengthSq() ? direction : viewDirection("iso", zUp), distance)
      controls.update()
      renderNow()
      setActiveView(name === "fit" ? undefined : name)
      setSavedCamera({
        position: [camera.position.x, camera.position.y, camera.position.z],
        target: [controls.target.x, controls.target.y, controls.target.z],
        zUp,
      })
    }

    const saved = savedCameraRef.current
    if (saved && saved.zUp === zUp) {
      const distance = Math.max(fitDistance(), new Vector3(...saved.position).distanceTo(new Vector3(...saved.target)))
      camera.near = distance / 1000
      camera.far = distance * 100
      camera.updateProjectionMatrix()
      camera.position.set(...saved.position)
      controls.target.set(...saved.target)
      controls.update()
      setActiveView(undefined)
      renderNow()
    } else {
      showView.current("iso")
    }

    return () => {
      scene.remove(object, grid)
      disposeObject(grid)
    }
  }, [model, bounds, activated, suspended, setSavedCamera])

  // Sync canvas size right before paint if the window resized while this tab was hidden.
  useLayoutEffect(() => {
    if (active) runtimeRef.current?.syncSize()
  }, [active])

  if (error && !model) return <p role="alert" className="wrap-anywhere px-3 py-2 text-xs text-destructive">{error}</p>
  if (!model || !bounds) return <p role="status" className="px-3 py-2 text-xs text-muted-foreground">Loading model…</p>

  const unit = model.unit ?? assumedUnit
  const { width, depth, height } = bounds
  const symbol = unitSymbols[unit]

  return <div className="flex min-h-0 flex-1 flex-col gap-2" onKeyDown={event => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.target instanceof HTMLSelectElement) return
    const key = event.key.toUpperCase()
    if (key === "F") {
      event.preventDefault()
      showView.current?.("fit")
      return
    }
    const view = presetViews.find(item => item.key === key)
    if (!view) return
    event.preventDefault()
    showView.current?.(view.name)
  }}>
    {error && <p role="alert" className="wrap-anywhere px-3 pt-2 text-xs text-destructive">{error}</p>}
    <div ref={host} tabIndex={0} role="img" aria-label={`3D view of ${path}. Drag to orbit, right-drag or Shift-drag to pan, scroll to zoom.`}
      className="relative min-h-0 flex-1 overflow-hidden rounded-lg outline-none focus-visible:ring-1 focus-visible:ring-ring" />
    <div role="group" aria-label="Model controls" className="mb-2 flex items-center gap-0.5 self-center rounded-full border border-border/30 bg-sidebar-accent p-1 text-xs [&>button:focus-visible]:bg-accent">
      <Button type="button" size="icon-xs" variant="ghost" aria-label="Fit to view" title="Fit to view (F)" onClick={() => showView.current?.("fit")}>
        <Icon icon={FitToScreenIcon} className="size-3.5" />
      </Button>
      <div className="mx-0.5 h-3.5 w-px bg-border" aria-hidden="true" />
      {presetViews.map(({ name, label, key }) => (
        <Button key={name} type="button" size="icon-xs" variant="ghost" aria-label={`${label} view`} title={`${label} view (${key})`}
          aria-pressed={activeView === name} className="aria-pressed:bg-accent aria-pressed:text-foreground"
          onClick={() => showView.current?.(name)}>
          {name === "iso" ? <Icon icon={CubeIcon} className="size-3.5" /> : <CubeFaceIcon face={name} />}
        </Button>
      ))}
      <div className="mx-0.5 h-3.5 w-px bg-border" aria-hidden="true" />
      <Popover.Root open={infoOpen} onOpenChange={setInfoOpen}>
        <Popover.Trigger asChild>
          <Button type="button" size="icon-xs" variant="ghost" aria-label="Model details" title="Model details"
            className="data-[state=open]:bg-accent data-[state=open]:text-foreground">
            <Icon icon={InformationCircleIcon} className="size-3.5" />
          </Button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content side="top" align="center" sideOffset={8} aria-label="Model details"
            className="z-50 w-64 rounded-xl border border-border/30 bg-popover p-3 text-xs text-popover-foreground shadow-[0_6px_24px_rgb(0_0_0/.14)] tabular-nums outline-none">
            <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2">
              <dt className="text-muted-foreground">Size</dt>
              <dd className="text-end font-medium" title="Bounding box width × depth × height">{format(width)} × {format(depth)} × {format(height)} {symbol}</dd>
              <dt className="text-muted-foreground">Units</dt>
              <dd className="flex justify-end">
                {model.unit
                  ? <span className="text-muted-foreground">{symbol} (from file)</span>
                  : <select aria-label="Units for this unitless model" title="The file declares no unit" value={assumedUnit}
                    onChange={event => setAssumedUnit(event.target.value as LengthUnit)}
                    className="min-w-0 rounded-md border border-border/30 bg-sidebar-accent px-1.5 py-0.5 text-xs text-foreground">
                    {assumedUnits.map(option => <option key={option} value={option}>{unitSymbols[option]} (assumed)</option>)}
                  </select>}
              </dd>
              <dt className="text-muted-foreground">Triangles</dt>
              <dd className="text-end">{model.triangles.toLocaleString()}</dd>
              <dt className="text-muted-foreground">Grid</dt>
              <dd className="text-end">{format(bounds.step)} {symbol}</dd>
              <dt className="text-muted-foreground">Up axis</dt>
              <dd className="text-end">{model.zUp ? "Z-up" : "Y-up"}</dd>
            </dl>
            <p className="mt-2.5 border-t border-border/30 pt-2 text-[11px] text-muted-foreground">F fit · 1 Front · 3 Right · 7 Top · 0 Iso</p>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  </div>
}
