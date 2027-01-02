// `helios chats`, `send` and `watch`: chat access from a terminal through the running hub.
// Sends always queue on the chat's saved route, the same way a PR watch wakes a chat;
// approvals and questions stay in the desktop.
import { randomUUID } from "node:crypto"
import { basename } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { activeRun, runsByThread, type RuntimeView } from "../src/shared/runtime.ts"
import { RunStream, type WireRuntime } from "../src/shared/runDelta.ts"
import type { HubSnapshot, SavedTurn } from "../src/shared/hub.ts"
import { moveRunning } from "../src/shared/chatMove.ts"
import { delegationWait } from "../src/shared/delegation.ts"
import { readConnection } from "./hubConnection.ts"

export type State = "working" | "needs input" | "needs attention" | "idle"
type Chat = { id: string, title: string, project: string, state: State, updatedAt?: number }
type WatchResult = { chat: string, state: string, exitCode: number, message?: string }

const HUB_UNREACHABLE = "The Helios hub is not answering. Check it with: helios hub status"
const WATCHDOG_MS = 65_000
const RECONNECT_TIMEOUT_MS = 20_000

function hub(dataDir: string) {
  const initial = readConnection(dataDir)
  if (!initial) throw new Error("The Helios hub is not running. Start it with: helios hub start")
  return async <T>(path: string, body?: unknown): Promise<T> => {
    const connection = readConnection(dataDir) ?? initial
    const response = await fetch(`http://127.0.0.1:${connection.port}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${connection.token}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30_000),
    }).catch(() => { throw new Error(HUB_UNREACHABLE) })
    const result = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(result.error ?? `The hub returned ${response.status}.`)
    return result as T
  }
}
type Hub = ReturnType<typeof hub>

/** The chat's own turns, oldest first. Delegated work runs under assignments and is left out. */
export const chatRuns = (view: RuntimeView, threadId: string) =>
  (runsByThread(view.runs).get(threadId) ?? []).filter(run => run.participantId && !run.assignmentId).sort((a, b) => a.sequence - b.sequence)

function runtimeCursor(view: Pick<RuntimeView, "runs">, current = 0) {
  let cursor = current
  for (const run of view.runs) if (run.sequence > cursor) cursor = run.sequence
  return cursor
}

function applyRuntime(view: RuntimeView, update: Pick<RuntimeView, "runs"> & Partial<RuntimeView>): RuntimeView {
  const runs = update.runs.length ? new Map(view.runs.map(run => [run.id, run])) : undefined
  if (runs) for (const run of update.runs) {
    const previous = runs.get(run.id)
    if (previous && previous.sequence >= run.sequence) continue
    runs.set(run.id, run)
  }
  return { ...view, ...update, runs: runs ? [...runs.values()] : view.runs }
}

/** Delegated work belongs to the chat that asked for it, including work its children delegated in turn. */
export function delegatedTasks(view: RuntimeView, threadId: string) {
  const threads = new Set([threadId])
  const tasks = []
  for (let added = true; added;) {
    added = false
    for (const task of view.delegations ?? []) {
      if (threads.has(task.parentThreadId) && !threads.has(task.child.id)) { threads.add(task.child.id); tasks.push(task); added = true }
    }
  }
  return { threads, tasks }
}

export function stateOf(view: RuntimeView, threadId: string): State {
  const { threads, tasks } = delegatedTasks(view, threadId)
  // A new worktree runs its setup before the first turn, so the chat has no run yet.
  const setups = (view.setups ?? []).filter(setup => threads.has(setup.threadId)).map(setup => setup.state)
  const move = view.moves?.findLast(item => item.threadId === threadId)?.state
  if (setups.includes("approval") || view.approvals.some(approval => threads.has(approval.threadId))) return "needs input"
  if (move === "uncertain" || setups.some(state => state === "failed" || state === "uncertain" || state === "dispatch")) return "needs attention"
  const runs = chatRuns(view, threadId)
  if (runs.some(run => run.state === "uncertain") || view.queued?.some(item => item.threadId === threadId && item.state === "held") ||
    tasks.some(task => delegationWait(task) === "held")) return "needs attention"
  // A parent stays open until its children settle and their results come back through a continuation.
  return setups.some(state => state !== "done") || (move && moveRunning(move)) || runs.some(run => activeRun(run.state)) || view.queued?.some(item => item.threadId === threadId) ||
    tasks.some(task => delegationWait(task) === "waiting") ? "working" : "idle"
}

async function listChats(request: Hub) {
  const [snapshot, view] = await Promise.all([request<HubSnapshot>("/snapshot?history=0"), request<RuntimeView>("/runtime?commandSets=1")])
  const delegated = new Set(view.delegations?.map(delegation => delegation.child.id))
  const list = snapshot.projects.filter(project => project.registration !== "removed").flatMap(project =>
    project.sessions.filter(chat => !chat.parentThreadId && !delegated.has(chat.id)).map((chat): Chat => ({
      id: chat.id, title: chat.title, project: project.name ?? basename(project.directory),
      state: stateOf(view, chat.id), updatedAt: chat.updatedAt,
    })))
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
  return { chats: list, view }
}

/** Accepts a chat ID, a unique ID prefix, or a unique part of its title. */
async function findChat(request: Hub, query: string) {
  const { chats, view } = await listChats(request)
  const exact = chats.find(chat => chat.id === query)
  if (exact) return { chat: exact, view }
  const needle = query.toLowerCase()
  const byId = chats.filter(chat => chat.id.startsWith(query))
  const matches = byId.length ? byId : chats.filter(chat => chat.title.toLowerCase().includes(needle))
  if (matches.length === 1) return { chat: matches[0], view }
  if (!matches.length) throw new Error(`No chat matches "${query}". List chats with: helios chats`)
  throw new Error(`"${query}" matches ${matches.length} chats. Use more of the ID:\n` + matches.slice(0, 10).map(chat => `  ${chat.id}  ${chat.title}`).join("\n"))
}

export const replyText = (turn?: SavedTurn) => turn?.parts.flatMap(part => part.type === "text" && !part.phase ? [part.text] : []).join("\n\n") ?? ""

export async function chats(dataDir: string, options: { project?: string, attention: boolean }) {
  const project = options.project?.toLowerCase()
  return (await listChats(hub(dataDir))).chats.filter(chat =>
    (!project || chat.project.toLowerCase().includes(project)) && (!options.attention || chat.state.startsWith("needs")))
}

export async function send(dataDir: string, query: string, prompt: string) {
  if (!prompt.trim()) throw new Error("Enter a message to send.")
  const request = hub(dataDir)
  const { chat, view } = await findChat(request, query)
  const last = chatRuns(view, chat.id).at(-1)
  if (!last) throw new Error(`"${chat.title}" has no saved route yet. Send its first message from Helios.`)
  const id = `cli-${randomUUID()}`
  await request("/runs/queue", { id, runId: last.id, prompt })
  return { ok: true, chat: chat.id, title: chat.title, queued: id }
}

/** Follows runtime deltas over /ws until `onView` returns a result, reconnecting if the hub restarts. */
async function followRuntime<T>(dataDir: string, initial: RuntimeView, onView: (view: RuntimeView) => T | undefined): Promise<T> {
  let view = initial
  let cursor = runtimeCursor(view)
  let hubId: string | undefined
  let disconnectedAt: number | undefined
  let backoff = 250
  for (;;) {
    const connection = readConnection(dataDir)
    if (connection) {
      const outcome = await new Promise<{ done: true, value: T } | { done: false }>(resolve => {
        let settled = false
        let reset = false
        const stream = new RunStream()
        const socket = new WebSocket(`ws://127.0.0.1:${connection.port}/ws`)
        let watchdog: ReturnType<typeof setTimeout> | undefined
        const finish = (result: { done: true, value: T } | { done: false }) => {
          if (settled) return
          settled = true
          clearTimeout(watchdog)
          socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null
          try { if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) socket.close() } catch {}
          resolve(result)
        }
        const resetWatchdog = (ms = WATCHDOG_MS) => {
          clearTimeout(watchdog)
          watchdog = setTimeout(() => finish({ done: false }), ms)
        }
        resetWatchdog(10_000)
        socket.onopen = () => socket.send(JSON.stringify({ type: "auth", token: connection.token }))
        socket.onmessage = event => {
          resetWatchdog()
          try {
            const message = JSON.parse(String(event.data)) as { type?: string, id?: string, frame?: number, view?: WireRuntime }
            if (message.type === "hello") {
              if (hubId && message.id && message.id !== hubId) { cursor = 0; reset = true }
              hubId = message.id
              socket.send(JSON.stringify({
                type: "subscribe", channel: "runtime", deltas: true, after: cursor,
                delegations: reset ? undefined : view.delegationsVersion,
              }))
            } else if (message.type === "runtime" && message.view) {
              const runs = stream.read(message.view.runs, message.frame)
              const update = { ...message.view, runs }
              disconnectedAt = undefined
              backoff = 250
              view = reset ? update : applyRuntime(view, update)
              reset = false
              cursor = runtimeCursor(update, cursor)
              const value = onView(view)
              if (value !== undefined) finish({ done: true, value })
            }
          } catch { finish({ done: false }) }
        }
        socket.onerror = () => finish({ done: false })
        socket.onclose = () => finish({ done: false })
      })
      if (outcome.done) return outcome.value
    }
    disconnectedAt ??= Date.now()
    if (Date.now() - disconnectedAt >= RECONNECT_TIMEOUT_MS) throw new Error(HUB_UNREACHABLE)
    await delay(backoff)
    backoff = Math.min(2_000, backoff * 2)
  }
}

/** Follows a chat until its queued and running work settles. Exit codes: 0 completed, 1 failed or stopped, 2 needs input, 3 needs reconciliation. */
export async function watch(dataDir: string, query: string, print: (text: string) => void): Promise<WatchResult> {
  const request = hub(dataDir)
  const { chat, view } = await findChat(request, query)
  const start = chatRuns(view, chat.id).at(-1)?.sequence ?? 0
  let printed = { runId: "", length: 0 }
  const inspect = (currentView: RuntimeView) => {
    const runs = chatRuns(currentView, chat.id)
    const current = runs.filter(run => run.sequence > start || activeRun(run.state)).at(-1)
    if (current?.turn) {
      const text = replyText(current.turn)
      if (printed.runId !== current.id) printed = { runId: current.id, length: 0 }
      if (text.length > printed.length) { print(text.slice(printed.length)); printed.length = text.length }
    }
    const state = stateOf(currentView, chat.id)
    if (state === "needs input") return { result: { chat: chat.id, state, exitCode: 2, message: `"${chat.title}" needs input. Open Helios to answer: helios open` } as WatchResult }
    if (state === "needs attention") return { result: { chat: chat.id, state, exitCode: 3, message: `"${chat.title}" needs attention in Helios (a held follow-up or a run to reconcile).` } as WatchResult }
    if (state === "idle") return { current, settled: current?.state ?? runs.at(-1)?.state }
    return undefined
  }
  const outcome = inspect(view) ?? await followRuntime(dataDir, view, inspect)
  if ("result" in outcome) return outcome.result!
  // A full runtime view leaves out settled turns, so the end of the reply comes from saved history.
  if (outcome.current && !outcome.current.turn) {
    const { turns } = await request<{ turns: SavedTurn[] }>(`/threads/${chat.id}/turns?limit=1`)
    const text = replyText(turns.at(-1))
    if (printed.runId !== outcome.current.id) printed = { runId: outcome.current.id, length: 0 }
    if (text.length > printed.length) print(text.slice(printed.length))
  }
  return { chat: chat.id, state: outcome.settled ?? "idle", exitCode: outcome.settled === "failed" || outcome.settled === "interrupted" ? 1 : 0 }
}
