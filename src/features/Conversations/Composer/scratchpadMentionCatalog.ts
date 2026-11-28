import { createContext } from "react"
import type { ScratchpadMention } from "@/shared/scratchpads"

export type ScratchpadChoice = ScratchpadMention & { open: () => void }

export const ScratchpadMentionCatalog = createContext<() => ReadonlyMap<string, ScratchpadChoice>>(() => new Map())

/** Flushes pending debounced autosaves for `@scratchpad:` mentions before a prompt dispatches. */
export const FlushScratchpads = createContext<((prompt: string) => Promise<void>) | undefined>(undefined)

