export type ImportCandidate = {
  key: string; nativeId: string; parentNativeId?: string; title: string; directory: string; updatedAt: number
  continuation: "history-only" | "source-unavailable"; gaps: string[]
}
export type ImportSelection = { key: string; directory: string }
export type ImportedHistory = ImportCandidate & { turns: import("./hub.js").SavedTurn[] }
export interface ProviderImporter {
  discover(home: string): Promise<{ conversations: ImportCandidate[]; warnings: string[] }>
  read(home: string, key: string): Promise<ImportedHistory>
  validateBinding(home: string, key: string): Promise<{ continuation: "history-only" | "source-unavailable"; reason: string }>
  capabilities: { provider: string; nativeContinuation: boolean }
}

export type ImportInfo = { providerKind?: import("./runtime.js").ProviderKind; sourceName?: string; sourceHost?: string; sourceHome?: string; sourceDirectory?: string; nativeId: string; parentNativeId?: string; continuation: "history-only" | "resumed"; added?: true; shown?: true }
export type SourceContinuation = { revision: number; participantId: string; modelId: string }

export type SourceChat = { turns: import("./hub.js").SavedTurn[]; gaps: string[]; accountId?: string; readImage?: (path: string) => Promise<string> }
export type ReadSourceChat = (id: string, signal?: AbortSignal) => Promise<SourceChat>
export type RemoteSource = { id: string; hostId: string; home: string }
export type RemoteDiscovery = { source: RemoteSource; conversations: ImportCandidate[]; warnings: string[]; complete: boolean; capabilities: { provider: string; nativeContinuation: boolean }; reason: string }

/** A chat in an agent's own history, listed for review before it is imported. */
export type NativeChat = { accountId: string; accountName: string; provider: string; host: string; nativeId: string; title: string; directory: string; updatedAt: number; state?: "added" | "imported"; projectId?: string }
