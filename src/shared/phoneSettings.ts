/** Desktop management only. These routes never run on the phone listener. */
export type PhoneSettings = {
  addresses: { address: string; tailscale: boolean }[]
  address?: string
  port: number
  listening: boolean
  error?: string
  pairing?: {
    link: string; manualCode: string; expiresAt: number
    /** A phone scanned the code and shows one of these numbers. */
    match?: { name: string; choices: number[]; state: "waiting" | "approved" | "paired" }
  }
  phones: { id: string; name: string; pairedAt: number }[]
}
export type PhoneAction = { action: "configure"; address: string | null } | { action: "pair" } | { action: "match"; number: number } | { action: "cancel" } | { action: "remove"; id: string }

export type PhoneWorkspace = {
  revision: number
  added: { projectId: string; chat: import("./hub.ts").SavedThread }[]
  removed: string[]
}

/** Desktop-owned inputs for Activity, sidebar layout, and inherited project defaults. */
export type PhoneDesktop = {
  archivedChats: string[]
  temporary: string[]
  defaultMode: import("./runner.ts").Mode
  defaultModel?: string
  visualReplies: import("./runtime.ts").VisualReplies
  sidebarLayout?: import("./sidebarLayout.ts").SidebarRowLayout
}
