/** Agents with a logo in the Live Activity. Others show a terminal symbol. */
export type ActivityAgent = "codex" | "cursor" | "claude" | "antigravity"
export type ActivityKind = "working" | "approval" | "question" | "attention" | "finished" | "failed" | "stopped"
export type ActivityRow = { title: string; kind: ActivityKind; agent?: ActivityAgent; startedAt?: number }

/** What a Live Activity shows. iOS limits it to 4 KB, so text is cut before it gets here. */
export type ActivityState = {
  /** The phone’s appearance can differ from the widget host’s environment. */
  colorScheme?: "light" | "dark"
  kind: ActivityKind | "several"
  title: string
  subtitle: string
  agent?: ActivityAgent
  /** The current step, the command to allow, the question, or the start of the reply. */
  text?: string
  /** Counts up from here while the chat works. */
  startedAt?: number
  files?: number
  additions?: number
  deletions?: number
  /** The chats of `several`, the ones that need the user first. */
  rows?: ActivityRow[]
  /** When the phone last heard from the computer. */
  updatedAt: number
  /** The phone lost the computer. iOS also marks an activity stale by itself while the app is closed. */
  offline?: boolean
}

export const activityLabels: Record<ActivityKind, string> = {
  working: "Working", approval: "Needs approval", question: "Question", attention: "Needs you", finished: "Done", failed: "Failed", stopped: "Stopped",
}

/** The states on the Live Activities page, timed from when they are shown. */
export function activityExamples(): { name: string; state: ActivityState }[] {
  const now = Date.now()
  const chat = { title: "Search shortcuts", subtitle: "helios-web · Mac mini", agent: "codex", updatedAt: now } as const
  const waiting = { subtitle: "Keyboard conflicts · Mac mini", agent: "claude", updatedAt: now } as const
  const working = { ...chat, kind: "working", text: "Running the search tests", startedAt: now - 84_000, additions: 128, deletions: 24 } as const
  return [
    { name: "Working", state: working },
    { name: "Needs approval", state: { ...waiting, kind: "approval", title: "Allow this command?", text: "pnpm test:browser shortcuts" } },
    { name: "Question", state: { ...waiting, kind: "question", title: "Claude Code has a question", text: "Should ⌘K still open search while a dialog is showing?" } },
    { name: "Finished", state: { ...chat, kind: "finished", subtitle: "Finished in 4m 12s", text: "⌘K now searches every chat. Tests pass.", files: 6, additions: 128, deletions: 24 } },
    { name: "Failed", state: { ...chat, kind: "failed", subtitle: "Failed after 4m 12s", text: "The agent stopped responding." } },
    { name: "Several chats", state: { kind: "several", title: "3 chats", subtitle: "helios-web", updatedAt: now, rows: [
      { title: "Keyboard conflicts", kind: "approval", agent: "claude" },
      { title: "Search shortcuts", kind: "working", agent: "codex", startedAt: now - 84_000 },
      { title: "Tidy settings rows", kind: "finished", agent: "cursor" },
    ] } },
    { name: "Reconnecting", state: { ...working, updatedAt: now - 120_000, offline: true } },
  ]
}

/** One chat from start to finish, for **Play a full run**. */
export function activityRun(): ActivityState[] {
  const startedAt = Date.now()
  const chat = { title: "Search shortcuts", subtitle: "helios-web · Mac mini", agent: "codex", updatedAt: startedAt } as const
  const working = { ...chat, kind: "working", startedAt } as const
  return [
    { ...working, text: "Reading the shortcut handlers" },
    { ...working, text: "Editing the search dialog", additions: 46, deletions: 8 },
    { ...chat, kind: "approval", title: "Allow this command?", subtitle: "Search shortcuts · Mac mini", text: "pnpm test:browser shortcuts" },
    { ...working, text: "Running the search tests", additions: 128, deletions: 24 },
    { ...chat, kind: "finished", subtitle: "Finished in 16s", text: "⌘K now searches every chat. Tests pass.", files: 6, additions: 128, deletions: 24 },
  ]
}
