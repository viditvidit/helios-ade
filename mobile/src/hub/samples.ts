import type { ToolAction, ToolPart, TranscriptPart } from "@helios/shared/runner"
import type { ChatDetail, ChatTurn, Computer, InboxStatus, Project } from "./types"

export const computers: Computer[] = [
  { id: "mac", name: "MacBook Pro", kind: "laptop", available: true },
  { id: "linux", name: "Linux VM", kind: "server", available: true },
]

export const projects: Project[] = [
  { id: "helios", name: "Helios", computerIds: ["mac", "linux"] },
  { id: "website", name: "Website", computerIds: ["mac", "linux"] },
  { id: "reports", name: "Reports", computerIds: ["mac", "linux"] },
]

const folders: Record<string, string> = { helios: "helios-web", website: "helios-website", reports: "reports" }
export const folderFor = (projectId: string) => folders[projectId] ?? projectId

export const codex = { providerKind: "codex", agent: "Codex", model: "GPT-5.4" } as const
const claude = { providerKind: "claude", agent: "Claude Code", model: "Opus 4.6" } as const
const minute = 60_000
const hour = 60 * minute
const day = 24 * hour
const now = Date.now()

const text = (text: string): TranscriptPart => ({ type: "text", text })
const note = (text: string): TranscriptPart => ({ type: "text", phase: "commentary", text })
const tool = (kind: ToolAction["kind"], target: string, output: string): ToolPart => ({
  type: "tool", name: target, action: { kind, targets: [target] }, status: "completed", output,
})

type Sample = {
  id: string
  title: string
  projectId: string
  computerId: string
  ago: number
  status: InboxStatus
  pinned?: boolean
  agent?: typeof codex | typeof claude
  history?: [string, string][]
  prompt: string
  parts: TranscriptPart[]
  files?: ChatTurn["files"]
  failed?: boolean
  approval?: ChatDetail["approval"]
}
/** Sample transcripts are always loaded. */
export type LoadedChat = ChatDetail & { turns: ChatTurn[] }

function sample(input: Sample): LoadedChat {
  const { id, title, projectId, computerId, status, pinned = false, agent = codex, history = [], approval } = input
  const updatedAt = now - input.ago
  const running = status === "working" || status === "attention"
  const startedAt = running ? updatedAt : updatedAt - 102_000
  const turns = history.map<ChatTurn>(([prompt, reply], index) => {
    const start = startedAt - (history.length - index) * 5 * minute
    return {
      ...agent, id: `${id}-${index}`, prompt, state: "completed", startedAt: start, finishedAt: start + minute,
      parts: [text(reply)], files: [],
    }
  })
  turns.push({
    ...agent, id: `${id}-${history.length}`, prompt: input.prompt, parts: input.parts, files: input.files ?? [],
    state: running ? "running" : input.failed ? "failed" : "completed", startedAt, finishedAt: running ? undefined : updatedAt,
  })
  return {
    chat: {
      id, title, projectId, computerId, folder: folderFor(projectId), status, updatedAt, pinned,
      action: approval ? "Review permission" : undefined,
    },
    turns, approval, hasEarlier: false, loadingEarlier: false, queued: [], outbox: [],
  }
}

export const samples: LoadedChat[] = [
  sample({
    id: "mobile", title: "Mobile app structure", projectId: "helios", computerId: "mac",
    ago: 2 * minute, status: "review", pinned: true,
    history: [
      ["Where should the phone app live?", "Keep it in `mobile/` with its own package and lockfile. It can share the desktop transcript types directly."],
      ["What opens first?", "Open **Chats**. A returning user can pick up a reply or handle a permission request immediately."],
      ["I work on two computers. How do I switch?", "Put **All**, **MacBook Pro** and **Linux VM** above the list. Keep the selected computer when switching views."],
      ["Can I see chats by project?", "Yes. The menu switches between Activity and Projects. Both views use the same chat IDs."],
      ["What belongs on a row?", "A short title, the last update time and the folder. Include the computer when the list spans devices."],
      ["How do I pin a chat?", "Swipe right to pin. Swipe left for Complete and Delete. Ask for confirmation before deleting."],
      ["What if the agent is still running?", "Disable Complete for that turn. Opening the chat shows the latest step and a Stop button."],
      ["And when it finishes?", "Move the chat to **Review** until the reply has been read."],
      ["Should commands show the entire output?", "Lead with a one-line summary. Keep the command and its output together in the expanded step."],
      ["Can I approve a command from the phone?", "Show the exact command and the choices supplied by the agent. Bind the decision to that request ID."],
      ["Can we build this before pairing is ready?", "Yes. Use an in-memory hub so navigation, approvals and streaming work offline."],
    ],
    prompt: "Summarize the split between the screens and the hub. Show me the API for opening a chat.",
    parts: [
      note("I’ll trace how a row opens its transcript."),
      tool("read", "mobile/src/hub/types.ts", "export type ChatDetail = { chat: InboxChat; turns: ChatTurn[]; approval?: PendingApproval }"),
      text("The screens share one chat ID.\n\n- **Inbox** reads the list with `useInbox()`.\n- **Chat** subscribes to just the selected conversation.\n- **Composer** sends follow-ups through `hub.send`.\n\n```ts\nconst detail = useChat(id)\nif (!detail) return null\n```\n\nIf the chat is deleted, the subscription returns `undefined`."),
    ],
  }),
  sample({
    id: "checks", title: "Run the workspace checks", projectId: "helios", computerId: "linux",
    ago: 4 * minute, status: "attention",
    prompt: "Run the test suite on the Linux VM and flag any failures.",
    parts: [
      tool("read", "package.json", '"test": "node --test"'),
      note("I found the test script. I need permission to run it on the Linux VM."),
    ],
    approval: {
      id: "run-tests", runId: "checks-0", threadId: "checks", method: "item/commandExecution/requestApproval", details: "npm test",
      options: [{ id: "decline", label: "Decline" }, { id: "accept", label: "Allow once" }],
    },
  }),
  sample({
    id: "export", title: "Stream large CSV exports", projectId: "reports", computerId: "linux",
    ago: 7 * minute, status: "working", agent: claude,
    prompt: "The monthly export runs out of memory at 500k rows. Find the bottleneck.",
    parts: [
      note("I’ll compare peak memory for a single batch and the full month."),
      tool("search", "writeCsv", "src/export.ts:42  writeCsv(await query.all())"),
      note("The query loads every row before writing the header. I’m measuring the cursor version now."),
    ],
  }),
  sample({
    id: "reboot", title: "Fix session recovery after reboot", projectId: "helios", computerId: "linux",
    ago: 12 * minute, status: "review",
    prompt: "Why do runs stay uncertain after the VM reboots?",
    parts: [
      note("I’ll check the order of the startup steps on the device."),
      tool("read", "hub/device.ts", "await listen()\nawait reconcileRuns()"),
      tool("edit", "hub/device.ts", "Moved reconciliation before listen()."),
      text("The device accepted connections before checking saved runs. I moved that check ahead of the first connection. A verified reboot now marks the old run **interrupted** without replaying the prompt."),
    ],
    files: [{ path: "hub/device.ts", additions: 9, deletions: 6 }, { path: "hub/recovery.ts", additions: 22, deletions: 2 }],
  }),
  sample({
    id: "images", title: "Resize the home page screenshots", projectId: "website", computerId: "mac",
    ago: 18 * minute, status: "working",
    prompt: "Check the screenshots on narrow displays and trim their download size.",
    parts: [
      tool("list", "public/screens", "inbox.png\nchat.png\nreview.png"),
      note("I’m generating smaller versions for phones and checking the text at 390px."),
    ],
  }),
  sample({
    id: "pricing", title: "Update the pricing page copy", projectId: "website", computerId: "mac",
    ago: hour, status: "review", agent: claude,
    prompt: "Make it clear that people can bring their existing subscriptions.",
    parts: [
      tool("edit", "src/pages/pricing.tsx", "Updated the heading and billing note."),
      text("The heading now reads **Use the subscriptions you already have**. The note below explains who bills for API usage."),
    ],
    files: [{ path: "src/pages/pricing.tsx", additions: 4, deletions: 7 }],
  }),
  sample({
    id: "retention", title: "Define weekly retention", projectId: "reports", computerId: "mac",
    ago: 6 * hour, status: "completed", pinned: true,
    prompt: "Document the denominator for the weekly retention chart.",
    parts: [text("Use everyone active last week as the denominator. Count returning users once, even if they opened several projects.\n\n`retention = returning / lastWeekActive`")],
  }),
  sample({
    id: "backfill", title: "Backfill missing events", projectId: "reports", computerId: "linux",
    ago: day, status: "completed", failed: true,
    prompt: "Restore the missing events from the weekend snapshot.",
    parts: [
      { ...tool("execute", "npm run backfill", "Snapshot missing: weekend.csv"), status: "failed" },
      text("The weekend snapshot is missing. No rows were written."),
    ],
  }),
  sample({
    id: "shortcuts", title: "Terminal keyboard shortcuts", projectId: "helios", computerId: "mac",
    ago: 3 * day, status: "idle",
    prompt: "How can I clear a terminal without closing it?",
    parts: [text("Focus the terminal and press **Command + K**. The shell keeps running in the same directory.")],
  }),
  sample({
    id: "links", title: "Repair broken guide links", projectId: "website", computerId: "linux",
    ago: 6 * day, status: "idle", agent: claude,
    prompt: "Fix the old links to device setup in the quickstart.",
    parts: [text("Both links now point to `/guides/devices`. I kept the section anchors so readers land on the right step.")],
    files: [{ path: "content/quickstart.md", additions: 2, deletions: 2 }],
  }),
  sample({
    id: "timezone", title: "Align daily totals with local time", projectId: "reports", computerId: "linux",
    ago: 14 * day, status: "completed",
    prompt: "Why are late evening orders missing from Monday’s report?",
    parts: [text("The query grouped orders by UTC day. I moved the timezone conversion before `date_trunc` so Monday includes the full local evening.")],
    files: [{ path: "queries/orders.sql", additions: 3, deletions: 1 }],
  }),
  sample({
    id: "theme", title: "Remember the preview theme", projectId: "helios", computerId: "mac",
    ago: 21 * day, status: "completed",
    prompt: "Keep the preview in dark mode when I switch tabs.",
    parts: [text("The preview now reads the saved theme when a tab reopens. New tabs still follow the system appearance.")],
    files: [{ path: "src/preview/theme.ts", additions: 12, deletions: 4 }],
  }),
]
