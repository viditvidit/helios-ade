import { createContext } from "react"

/** Code fence languages that render as generative UI. The rest of the feature loads lazily on first use. */
export const generativeUiFences = ["openui-lang", "openui"]

/** Sends a follow-up from a generative UI component, or is undefined where the chat cannot accept one. */
export const GenerativeUiSend = createContext<((message: string) => void) | undefined>(undefined)
