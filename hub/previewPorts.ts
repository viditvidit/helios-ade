import { normalize } from "node:path"
import { previewLoopback, previewPortNumber } from "../src/shared/previewPorts.ts"
import type { PreviewRoute } from "../src/shared/previewPorts.ts"
import type { Store } from "./store.ts"
import type { Devices } from "./devices.ts"
import type { Hosts } from "./hosts.ts"
import type { DiscoveredPort, PreviewDiscovery } from "./previewDiscovery.ts"
import { PreviewForward } from "./previewForward.ts"
import type { AutomaticPreview, PreviewShares } from "./previewShares.ts"

type ManualPort = { projectId: string; computerId: string; directory: string; port: number; address: string }
const keyFor = (computerId: string, port: number) => JSON.stringify([computerId, port])
const interval = 4000

export class PreviewPorts {
  private forwards = new Map<string, PreviewForward>()
  private manual = new Map<string, ManualPort[]>()
  private discovered = new Map<string, DiscoveredPort[]>()
  private busy?: Promise<void>
  private timer?: ReturnType<typeof setInterval>
  private closed = false

  private store: Store
  private hosts: Hosts
  private devices: Devices
  private local?: { discovery: PreviewDiscovery; shares: PreviewShares }

  /** `wanted` reports whether anyone could use a new forward. Without it, open forwards stay and scanning pauses. */
  constructor(store: Store, hosts: Hosts, devices: Devices, local?: { discovery: PreviewDiscovery; shares: PreviewShares; wanted: () => boolean }) {
    this.store = store
    this.hosts = hosts
    this.devices = devices
    this.local = local
    if (local) {
      this.timer = setInterval(() => { if (local.wanted()) this.scanNow() }, interval)
      this.timer.unref()
    }
  }

  scanNow() { if (!this.closed) void this.refresh().catch(console.error) }

  private project(id: unknown) {
    const project = this.store.registeredProjectId(id)
    if (!project) throw new Error("Choose a registered project.")
    return project
  }

  private recordedCheckout(projectId: string, computerId: string, directory: string) {
    return Boolean(this.store.db.prepare(`SELECT 1 FROM threads t JOIN runs r ON r.thread_id=t.id
      WHERE t.project_id=? AND json_extract(r.data,'$.executionDirectory')=?
        AND COALESCE(json_extract(r.data,'$.runtimeHostId'),json_extract(r.data,'$.hostId'),'local')=? LIMIT 1`)
      .get(projectId, directory, computerId))
  }

  private belongsToProject(projectId: string, computerId: string, listener: DiscoveredPort) {
    const owner = listener.runId && this.store.db.prepare("SELECT t.project_id FROM runs r JOIN threads t ON r.thread_id=t.id WHERE r.id=?")
      .get(listener.runId)?.project_id
    return owner ? owner === projectId : this.store.projectFolders(projectId, computerId)
      .some(directory => normalize(directory) === normalize(listener.directory)) || this.recordedCheckout(projectId, computerId, listener.directory)
  }

  private validateCheckout(projectId: string, computerId: string, directory: string) {
    const registered = this.store.projectFolders(projectId, computerId).includes(directory)
    if (typeof directory !== "string" || (!registered && !this.recordedCheckout(projectId, computerId, directory))) throw new Error("This checkout is unavailable in the project.")
  }

  async listDevicePorts(id: unknown, computerId: string, directory: string) {
    const projectId = this.project(id)
    this.validateCheckout(projectId, computerId, directory)
    const listeners = computerId === "local" && this.local
      ? await this.local.discovery.list([directory]) : await this.readDeviceListeners(computerId)
    return [...new Set(listeners.filter(listener =>
      normalize(listener.directory) === normalize(directory) && this.belongsToProject(projectId, computerId, listener)).map(listener => listener.port))]
  }

  private async readDeviceListeners(computerId: string) {
    const protectedPort = this.devices.connection(computerId).port
    const listeners = await this.devices.call<DiscoveredPort[]>(computerId, "/device/preview-ports", undefined, 8000)
    return listeners.filter(listener => listener.port !== protectedPort && previewPortNumber(listener.port))
  }

  private validate(projectId: string, computerId: string, directory: string, port: number) {
    if (!previewPortNumber(port)) throw new Error("Enter a port between 1 and 65535.")
    this.validateCheckout(projectId, computerId, directory)
    if (computerId !== "local" && this.devices.connection(computerId).port === port) {
      throw new Error("This port belongs to the Helios device runtime.")
    }
  }

  private addManual(port: ManualPort) {
    const key = keyFor(port.computerId, port.port)
    const existing = this.manual.get(key) ?? []
    this.manual.set(key, [...existing.filter(entry => entry.projectId !== port.projectId || entry.directory !== port.directory), port])
  }

  async resolve(id: unknown, route: PreviewRoute) {
    const projectId = this.project(id)
    const url = new URL(route.url)
    if (!["http:", "https:"].includes(url.protocol) || !previewLoopback(url) || url.username || url.password) throw new Error("Enter a localhost HTTP or HTTPS URL.")
    const port = Number(url.port || (url.protocol === "https:" ? 443 : 80))
    const { computerId, directory } = route
    this.validate(projectId, computerId, directory, port)
    if (computerId === "local") return url.href
    const key = keyFor(computerId, port)
    const forwardedAddress = this.forwards.get(key)?.address
    const listeners = this.discovered.get(computerId)?.filter(listener => listener.port === port &&
      normalize(listener.directory) === normalize(directory) && this.belongsToProject(projectId, computerId, listener))
    const automatic = listeners?.find(listener => listener.address === forwardedAddress) ?? listeners?.[0]
    const manual = this.manual.get(key)?.find(entry => entry.projectId === projectId && entry.directory === directory)
    const address = automatic?.address ?? forwardedAddress ?? manual?.address ??
      (["[::1]", "[::]"].includes(url.hostname) ? "::1" : "127.0.0.1")
    if (!automatic && !manual) this.addManual({ projectId, computerId, directory, port, address })
    url.hostname = "127.0.0.1"
    url.port = String(await this.forward(computerId, port, address))
    return url.href
  }

  private async forward(computerId: string, port: number, address: string) {
    if (this.closed) throw new Error("The preview service is shutting down.")
    const key = keyFor(computerId, port)
    let forward = this.forwards.get(key)
    if (!forward || forward.address !== address) {
      forward = new PreviewForward(this.hosts, computerId, port, address, forward?.close())
      this.forwards.set(key, forward)
    }
    return forward.open()
  }

  private refresh() {
    this.busy ??= this.scan().finally(() => { this.busy = undefined })
    return this.busy
  }

  private async scan() {
    const projects = this.store.db.prepare("SELECT id FROM projects WHERE COALESCE(registration,'added')='added'").all().map(row => String(row.id))
    const paired = new Set(this.devices.catalog().devices.map(device => device.hostId))
    const locations = projects.map(id => ({ id, roots: this.store.projectRoots(id) }))
    const computers = new Set(locations.flatMap(({ roots }) => roots.flatMap(root => paired.has(root.hostId) ? [root.hostId] : [])))
    const linked = locations.flatMap(({ id, roots }) => {
      const devices = new Set(roots.flatMap(root => computers.has(root.hostId) ? [root.hostId] : []))
      const directories = roots.flatMap(root => root.hostId === "local" ? [root.directory] : [])
      return devices.size && directories.length ? [{ id, devices, directories }] : []
    })
    const localDirectories = [...new Set(linked.flatMap(project => project.directories))]
    const listeners = localDirectories.length ? this.local?.discovery.list(localDirectories).catch(() => []) : undefined
    for (const computerId of this.discovered.keys()) if (!computers.has(computerId)) this.discovered.delete(computerId)
    const unreachable = new Set<string>()
    await Promise.all([...computers].map(async computerId => {
      try {
        const ports = await this.readDeviceListeners(computerId)
        if (!this.closed) this.discovered.set(computerId, ports)
      } catch {
        unreachable.add(computerId)
      }
    }))
    const local = await listeners ?? []
    if (this.closed) return
    const routes: AutomaticPreview[] = []
    for (const { id, devices } of linked) for (const listener of local) {
      if (listener.port < 1024 || !previewPortNumber(listener.port) || !this.belongsToProject(id, "local", listener)) continue
      for (const hostId of devices) routes.push({ projectId: id, hostId, port: listener.port, address: listener.address })
    }
    this.local?.shares.syncAutomatic(routes)
    await this.reconcile(projects, unreachable)
  }

  private async reconcile(projects: string[], unreachable: Set<string>) {
    if (this.closed) return
    const desired = new Map<string, { computerId: string; port: number; address: string }>()
    for (const [computerId, ports] of this.discovered) {
      for (const listener of ports) {
        const key = keyFor(computerId, listener.port)
        if (desired.has(key) && this.forwards.get(key)?.address !== listener.address) continue
        if (projects.some(project => this.belongsToProject(project, computerId, listener))) {
          desired.set(key, { computerId, port: listener.port, address: listener.address })
        }
      }
    }
    for (const [key, ports] of this.manual) {
      const existing = ports.filter(port => this.store.registeredProjectId(port.projectId))
      if (!existing.length) this.manual.delete(key)
      else {
        this.manual.set(key, existing)
        if (!desired.has(key) && existing[0].computerId !== "local") desired.set(key, existing[0])
      }
    }
    for (const [key, forward] of this.forwards) if (!desired.has(key)) {
      forward.close()
      this.forwards.delete(key)
    }
    await Promise.allSettled([...desired].flatMap(([key, port]) =>
      !unreachable.has(port.computerId) || this.manual.has(key) ? [this.forward(port.computerId, port.port, port.address)] : []))
  }

  close() {
    this.closed = true
    clearInterval(this.timer)
    for (const forward of this.forwards.values()) forward.close()
  }
}
