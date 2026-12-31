// `helios chats`, `send` and `watch`: chat access from a terminal through the running hub.
// Sends always queue on the chat's saved route, the same way a PR watch wakes a chat;
// approvals and questions stay in the desktop.
import { randomUUID } from "node:crypto"
import { basename } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { activeRun, type RuntimeView } from "../src/shared/runtime.ts"
import type { HubSnapshot, SavedTurn } from "../src/shared/hub.ts"
import { moveRunning } from "../src/shared/chatMove.ts"
import { delegationWait } from "../src/shared/delegation.ts"
import { readConnection } from "./hubConnection.ts"

type State = "working" | "needs input" | "needs attention" | "idle"
type Chat = { id: string, title: string, project: string, state: State, updatedAt?: number }

function hub(dataDir: string) {
  const connection = readConnection(dataDir)
  if (!connection) throw new Error("The Helios hub is not running. Start it with: helios hub start")
  return async <T>(path: string, body?: unknown): Promise<T> => {
    const response = await fetch(`http://127.0.0.1:${connection.port}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${connection.token}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30_000),
    }).catch(() => { throw new Error("The Helios hub is not answering. Check it with: helios hub status") })
    const result = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(result.error ?? `The hub returned ${response.status}.`)
    return result as T
  }
}
type Hub = ReturnType<typeof hub>

/** The chat's own turns, oldest first. Delegated work runs under assignments and is left out. */
const chatRuns = (view: RuntimeView, threadId: string) =>
  view.runs.filter(run => run.threadId === threadId && run.participantId && !run.assignmentId).sort((a, b) => a.sequence - b.sequence)

/** Delegated work belongs to the chat that asked for it, including work its children delegated in turn. */
function delegatedTasks(view: RuntimeView, threadId: string) {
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

function stateOf(view: RuntimeView, threadId: string): State {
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
  const [snapshot, view] = await Promise.all([request<HubSnapshot>("/snapshot?history=0"), request<RuntimeView>("/runtime")])
  const delegated = new Set(view.delegations?.map(delegation => delegation.child.id))
  return snapshot.projects.filter(project => project.registration !== "removed").flatMap(project =>
    project.sessions.filter(chat => !chat.parentThreadId && !delegated.has(chat.id)).map((chat): Chat => ({
      id: chat.id, title: chat.title, project: project.name ?? basename(project.directory),
      state: stateOf(view, chat.id), updatedAt: chat.updatedAt,
    })))
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
}

/** Accepts a chat ID, a unique ID prefix, or a unique part of its title. */
async function findChat(request: Hub, query: string) {
  const chats = await listChats(request)
  const exact = chats.find(chat => chat.id === query)
  if (exact) return exact
  const needle = query.toLowerCase()
  const byId = chats.filter(chat => chat.id.startsWith(query))
  const matches = byId.length ? byId : chats.filter(chat => chat.title.toLowerCase().includes(needle))
  if (matches.length === 1) return matches[0]
  if (!matches.length) throw new Error(`No chat matches "${query}". List chats with: helios chats`)
  throw new Error(`"${query}" matches ${matches.length} chats. Use more of the ID:\n` + matches.slice(0, 10).map(chat => `  ${chat.id}  ${chat.title}`).join("\n"))
}

const replyText = (turn?: SavedTurn) => turn?.parts.flatMap(part => part.type === "text" && !part.phase ? [part.text] : []).join("\n\n") ?? ""

export async function chats(dataDir: string, options: { project?: string, attention: boolean }) {
  const project = options.project?.toLowerCase()
  return (await listChats(hub(dataDir))).filter(chat =>
    (!project || chat.project.toLowerCase().includes(project)) && (!options.attention || chat.state.startsWith("needs")))
}

export async function send(dataDir: string, query: string, prompt: string) {
  if (!prompt.trim()) throw new Error("Enter a message to send.")
  const request = hub(dataDir)
  const chat = await findChat(request, query)
  const last = chatRuns(await request<RuntimeView>("/runtime"), chat.id).at(-1)
  if (!last) throw new Error(`"${chat.title}" has no saved route yet. Send its first message from Helios.`)
  const id = `cli-${randomUUID()}`
  await request("/runs/queue", { id, runId: last.id, prompt })
  return { ok: true, chat: chat.id, title: chat.title, queued: id }
}

/** Follows a chat until its queued and running work settles. Exit codes: 0 completed, 1 failed or stopped, 2 needs input, 3 needs reconciliation. */
export async function watch(dataDir: string, query: string, print: (text: string) => void) {
  const request = hub(dataDir)
  const chat = await findChat(request, query)
  const start = chatRuns(await request<RuntimeView>("/runtime"), chat.id).at(-1)?.sequence ?? 0
  let printed = { runId: "", length: 0 }
  for (;;) {
    const view = await request<RuntimeView>("/runtime")
    const runs = chatRuns(view, chat.id)
    const current = runs.filter(run => run.sequence > start || activeRun(run.state)).at(-1)
    if (current?.turn) {
      const text = replyText(current.turn)
      if (printed.runId !== current.id) printed = { runId: current.id, length: 0 }
      if (text.length > printed.length) { print(text.slice(printed.length)); printed.length = text.length }
    }
    const state = stateOf(view, chat.id)
    if (state === "needs input") return { chat: chat.id, state, exitCode: 2, message: `"${chat.title}" needs input. Open Helios to answer: helios open` }
    if (state === "needs attention") return { chat: chat.id, state, exitCode: 3, message: `"${chat.title}" needs attention in Helios (a held follow-up or a run to reconcile).` }
    if (state === "idle") {
      const settled = current?.state ?? runs.at(-1)?.state
      // A full runtime view leaves out settled turns, so the end of the reply comes from saved history.
      if (current) {
        const { turns } = await request<{ turns: SavedTurn[] }>(`/threads/${chat.id}/turns?limit=1`)
        const text = replyText(turns.at(-1))
        if (printed.runId !== current.id) printed = { runId: current.id, length: 0 }
        if (text.length > printed.length) print(text.slice(printed.length))
      }
      return { chat: chat.id, state: settled ?? "idle", exitCode: settled === "failed" || settled === "interrupted" ? 1 : 0 }
    }
    await delay(1000)
  }
}
