import type { DesktopState } from "../sessions/workspace-state"
import type { HubSnapshot, SavedProject } from "@/shared/hub"
import { validateProjects } from "@/shared/hub"

export class HubClient {
  private revision = 0
  private previous = ""
  private queue: Promise<void> = Promise.resolve()
  private identities = new Map<string, { id: string; workspaceId: string }>()
  private token: string
  constructor(token: string) { this.token = token }
  private async request(path: string, body?: unknown): Promise<HubSnapshot> {
    const response = await fetch(`http://127.0.0.1:1421${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error ?? `Hub returned ${response.status}`)
    validateProjects(result.projects)
    if (typeof result.hubId !== "string" || !/^[a-zA-Z0-9_-]{1,120}$/.test(result.hubId)) throw new Error("Invalid hub identity")
    if (!Number.isSafeInteger(result.revision) || result.revision < 0) throw new Error("Invalid hub revision")
    return result
  }
  private projectData(state: DesktopState): SavedProject[] {
    return state.projects.map(p => {
      let identity = this.identities.get(p.directory)
      if (!identity) {
        identity = { id: p.id ?? crypto.randomUUID(), workspaceId: p.workspaceId ?? crypto.randomUUID() }
        this.identities.set(p.directory, identity)
      }
      return { ...identity, hostId: "local", directory: p.directory, sessions: p.sessions.map(t => ({
        id: t.id, title: t.title, mode: t.mode, modelId: t.modelId, turns: t.turns, files: t.files, updatedAt: t.updatedAt,
      })) }
    })
  }
  async connect(local: DesktopState): Promise<DesktopState> {
    let snapshot = await this.request("/snapshot")
    this.revision = snapshot.revision
    for (const p of snapshot.projects) this.identities.set(p.directory, p)
    // Existing hub threads win. Local-only threads are imported once by identity.
    const importKey = `helios.imported.${snapshot.hubId}`
    const imported = localStorage.getItem(importKey) ? [] : this.projectData(local)
    const existingIds = new Set(snapshot.projects.flatMap(p => p.sessions.map(s => s.id)))
    const projects = snapshot.projects.map(p => ({ ...p, sessions: [...p.sessions] }))
    for (const p of imported) {
      const target = projects.find(candidate => candidate.directory === p.directory)
      const sessions = p.sessions.filter(s => !existingIds.has(s.id))
      if (target) target.sessions.push(...sessions)
      else projects.push({ ...p, sessions })
    }
    if (JSON.stringify(projects) !== JSON.stringify(snapshot.projects)) {
      snapshot = await this.request("/workspace", { id: crypto.randomUUID(), expectedRevision: this.revision, projects })
      this.revision = snapshot.revision
    }
    this.previous = JSON.stringify(snapshot.projects)
    localStorage.setItem(importKey, "complete")
    return { directory: local.directory ?? snapshot.projects[0]?.directory, projects: snapshot.projects.map(p => {
      const view = local.projects.find(v => v.directory === p.directory)
      return { ...p, tabs: view?.tabs.filter(id => p.sessions.some(t => t.id === id)) ?? [], active: view?.active,
        sessions: p.sessions.map(t => ({ ...view?.sessions.find(s => s.id === t.id), ...t, draft: view?.sessions.find(s => s.id === t.id)?.draft ?? "" })) }
    }) }
  }
  save(state: DesktopState) {
    const projects = this.projectData(state)
    const encoded = JSON.stringify(projects)
    this.queue = this.queue.then(async () => {
      if (encoded === this.previous) return
      const snapshot = await this.request("/workspace", { id: crypto.randomUUID(), expectedRevision: this.revision, projects })
      this.revision = snapshot.revision
      this.previous = encoded
    })
    // A failed queue stays failed: later UI writes cannot overwrite conflicting state.
    return this.queue
  }
}
