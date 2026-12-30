import { acpPermissionSummary, approvalFields, isAcpPermission } from "@helios/shared/approvalDetails"
import { cursorPlanRequest, participantDisplayLabel, type Approval } from "@helios/shared/runtime"
import { requireOptionalNativeModule } from "expo"
import { File } from "expo-file-system"
import type { LiveActivity } from "expo-widgets"
import { useEffect, useState } from "react"
import { AppState } from "react-native"
import { formatPlainTitle } from "@/chat/prompt-text"
import { formatDuration } from "@/chat/turn-work"
import { loadedChat, useConnection, useInbox, type Inbox, type InboxChat } from "@/hub"
import { activityLogos } from "./logos"
import type { ActivityAgent, ActivityKind, ActivityRow, ActivityState } from "./state"

/** Expo Go has no Live Activities. A development build does. */
export const liveActivitiesAvailable = process.env.EXPO_OS === "ios" && Boolean(requireOptionalNativeModule("ExpoWidgets"))

/** Confirms the connection while the app runs. Without it, iOS shows Reconnecting once the date passes. */
const heartbeatMs = 60_000
/** Saved chats can say "working" until the hub's answer arrives after a reconnect. */
const settleMs = 1_500
const staleAfterMs = 150_000
const finishedForMs = 15 * 60_000

type Widget = typeof import("./widget")
let widget: { chats: Widget["chatActivity"]; examples: Widget["exampleActivity"]; logos?: string } | undefined

function loadWidget() {
  if (!liveActivitiesAvailable) return
  if (!widget) {
    // Importing these where the native module is missing throws, so they load on first use.
    const { chatActivity, exampleActivity } = require("./widget") as Widget
    const { widgetsDirectory } = require("expo-widgets") as typeof import("expo-widgets")
    widget = { chats: chatActivity, examples: exampleActivity, logos: saveLogos(widgetsDirectory) }
  }
  return widget
}

function saveLogos(directory: string | null) {
  if (!directory) return
  try {
    for (const [agent, png] of Object.entries(activityLogos)) new File(directory, `agent-${agent}.png`).write(png, { encoding: "base64" })
    return directory.endsWith("/") ? directory : `${directory}/`
  } catch { /* The activity shows a plain symbol instead. */ }
}

const line = (text: string | undefined, length = 160) => {
  const flat = text?.replace(/\s+/g, " ").trim()
  return flat && (flat.length > length ? `${flat.slice(0, length - 1)}…` : flat)
}

function agentOf(chat: InboxChat): ActivityAgent | undefined {
  const agent = chat.providerKind ?? ""
  return Object.hasOwn(activityLogos, agent) ? agent as ActivityAgent : undefined
}

function kindOf(chat: InboxChat): ActivityKind {
  if (chat.status === "working") return "working"
  if (chat.status !== "attention") return chat.ended ?? "finished"
  return chat.action === "Answer question" ? "question" : chat.action === "Review permission" || chat.action === "Review plan" ? "approval" : "attention"
}

/** The question, or the command or action to allow. */
function requestText(approval: Approval) {
  if (approval.questions?.length) return approval.questions[0].question
  if (approval.method === cursorPlanRequest) return
  const fields = approvalFields(approval.details)
  const summary = isAcpPermission(approval) ? acpPermissionSummary(approval, fields) : undefined
  return summary ? summary.command ?? summary.action : typeof fields.command === "string" ? fields.command : undefined
}

function describe(chats: InboxChat[], inbox: Inbox, started: ReadonlyMap<string, number>): ActivityState {
  const titled = (chat: InboxChat, length?: number) => line(formatPlainTitle(chat.title, inbox.computers, inbox.chats, inbox.models), length) ?? "Chat"
  const projectOf = (chat: InboxChat) => inbox.projects.find(project => project.id === chat.projectId)?.name ?? chat.folder
  const updatedAt = Date.now()
  if (chats.length > 1) {
    const order: ActivityKind[] = ["approval", "question", "attention", "working"]
    const rank = (row: ActivityRow) => order.includes(row.kind) ? order.indexOf(row.kind) : order.length
    const rows = chats.map((chat): ActivityRow => ({ title: titled(chat, 60), kind: kindOf(chat), agent: agentOf(chat), startedAt: chat.startedAt }))
      .sort((a, b) => rank(a) - rank(b)).slice(0, 3)
    const projects = new Set(chats.map(projectOf))
    return { kind: "several", title: `${chats.length} chats`, subtitle: projects.size === 1 ? line([...projects][0], 40) ?? "" : "", rows, updatedAt }
  }
  const [chat] = chats, kind = kindOf(chat), detail = loadedChat(chat.id), turn = detail?.turns?.at(-1)
  const title = titled(chat), place = [projectOf(chat), inbox.computers.find(item => item.id === chat.computerId)?.name].filter(Boolean).join(" · ")
  const base = { kind, title, subtitle: line(place, 80) ?? "", agent: agentOf(chat), updatedAt }
  // Line counts come with the turn, so they show for chats this phone has open.
  const total = (key: "additions" | "deletions") => turn?.files.reduce((sum, file) => sum + (file[key] ?? 0), 0) || undefined
  const counts = { files: turn?.files.length || undefined, additions: total("additions"), deletions: total("deletions") }
  if (kind === "working") return { ...base, ...counts, startedAt: chat.startedAt, text: line(chat.preview) }
  if (chat.status === "attention") {
    const text = detail?.approval && line(requestText(detail.approval))
    const name = participantDisplayLabel(chat.agents?.[0]?.label, chat.providerKind)
    return kind === "attention"
      ? { ...base, subtitle: chat.action ?? base.subtitle }
      : { ...base, title: kind === "question" ? `${name} has a question` : chat.action === "Review plan" ? "Review this plan?" : "Allow this request?", subtitle: line(`${title} · ${place}`, 80) ?? "", text }
  }
  const from = started.get(chat.id), took = from && formatDuration(chat.updatedAt - from)
  const ending = kind === "finished" ? took ? `Finished in ${took}` : "Finished" : kind === "failed" ? took ? `Failed after ${took}` : "Failed" : "Stopped"
  return { ...base, ...counts, subtitle: ending, text: line(chat.preview) }
}

/** Start times of the chats in the current activity. A chat joins when it starts working. */
const tracked = new Map<string, number>()
let current: LiveActivity<ActivityState> | undefined
let adopted = false
/** The user swiped the activity away. It returns with the next round of work. */
let dismissed = false
let shown = ""

function reset() {
  tracked.clear()
  dismissed = false
  shown = ""
  current = undefined
}

function sync(inbox: Inbox, refresh: boolean) {
  const loaded = loadWidget()
  if (!loaded) return
  if (!adopted) {
    adopted = true
    // An activity can outlive the app. Continue one and close any others.
    const [first, ...rest] = loaded.chats.getInstances()
    current = first
    for (const extra of rest) void extra.end("immediate").catch(() => {})
  }
  for (const chat of inbox.chats) if (chat.status === "working") tracked.set(chat.id, chat.startedAt ?? tracked.get(chat.id) ?? chat.updatedAt)
  const chats = inbox.chats.filter(chat => tracked.has(chat.id))
  const active = chats.some(chat => chat.status === "working" || chat.status === "attention")
  if (!chats.length || !active) {
    const state = chats.length ? { ...describe(chats, inbox, tracked), logos: loaded.logos } : undefined
    void current?.end(state ? { after: new Date(Date.now() + finishedForMs) } : "immediate", state).catch(() => {})
    return reset()
  }
  if (dismissed) return
  const state = { ...describe(chats, inbox, tracked), logos: loaded.logos }
  const key = JSON.stringify({ ...state, updatedAt: 0 })
  if (key === shown && !refresh) return
  shown = key
  const stale = new Date(Date.now() + staleAfterMs)
  if (current) {
    const activity = current
    activity.update(state, stale).catch(() => {
      if (current !== activity) return
      current = undefined
      dismissed = true
    })
    return
  }
  // iOS starts an activity only while the app is open, and refuses when they are turned off in its Settings.
  if (AppState.currentState !== "active") { shown = ""; return }
  try { current = loaded.chats.start(state, chats.length === 1 ? `helios://chat/${chats[0].id}` : "helios://", stale) } catch { dismissed = true }
}

/** Shows running chats on the Lock Screen and in the Dynamic Island while this phone is connected. Draws nothing in the app. */
export function LiveActivitySync() {
  const inbox = useInbox()
  const connection = useConnection()
  const [beat, setBeat] = useState(0)
  const [ready, setReady] = useState(false)
  const live = connection.state === "live", unpaired = connection.state === "unpaired"
  useEffect(() => {
    if (!liveActivitiesAvailable) return
    const timer = setInterval(() => setBeat(value => value + 1), heartbeatMs)
    // Work that began while the app was in the background gets its activity on return.
    const subscription = AppState.addEventListener("change", state => { if (state === "active") setBeat(value => value + 1) })
    return () => { clearInterval(timer); subscription.remove() }
  }, [])
  useEffect(() => {
    if (!liveActivitiesAvailable || !live) return
    const timer = setTimeout(() => setReady(true), settleMs)
    return () => { clearTimeout(timer); setReady(false) }
  }, [live])
  useEffect(() => {
    if (!unpaired) return
    void current?.end("immediate").catch(() => {})
    reset()
  }, [unpaired])
  useEffect(() => { if (ready && inbox.loaded) sync(inbox, false) }, [ready, inbox])
  useEffect(() => {
    if (beat && ready && inbox.loaded) sync(inbox, true)
    // Only the heartbeat confirms an unchanged state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [beat])
  return null
}

/** The example iOS is showing now. One the user swiped away no longer counts, so the next trigger starts a new one. */
const runningExample = () => loadWidget()?.examples.getInstances()[0]

export const exampleRunning = () => Boolean(runningExample())

/** Starts the example Live Activity, or updates the one showing. Throws an Error with a message to show when iOS refuses. */
export async function showExample(state: ActivityState) {
  const loaded = loadWidget()
  if (!loaded) throw new Error("Live Activities need a development build of Helios.")
  const next = { ...state, logos: loaded.logos }
  const running = runningExample()
  if (running) {
    try { return await running.update(next) } catch { /* It ended just now. Start another. */ }
  }
  try { loaded.examples.start(next, "helios://live-activities") } catch {
    throw new Error("iOS didn’t start it. Check that Live Activities are on for Helios in the Settings app.")
  }
}

export async function endExample() {
  const running = loadWidget()?.examples.getInstances() ?? []
  await Promise.all(running.map(activity => activity.end("immediate").catch(() => {})))
}
