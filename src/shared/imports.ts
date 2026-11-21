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

export type ImportInfo = { nativeId: string; parentNativeId?: string; continuation: "history-only" }
