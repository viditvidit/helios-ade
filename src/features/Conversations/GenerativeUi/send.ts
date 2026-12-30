import { createContext } from "react"
import { staticPreviewFences } from "@/shared/staticPreview"

/** Code fence languages that render as generative UI. The rest of the feature loads lazily on first use. */
export const generativeUiFences = ["openui-lang", "openui"]

/** True inside agent reply text and plan views, so user prompts keep fences as code. */
export const GenerativeUiReply = createContext(false)

/** Sends a follow-up from a generative UI component, or is undefined where the chat cannot accept one. */
export const GenerativeUiSend = createContext<((message: string) => void) | undefined>(undefined)

/** Where a response collects its Choices, after its prose and other visuals. Without one, Choices render in place. */
export const GenerativeUiChoicesSlot = createContext<HTMLElement | null>(null)

const visualFences = [...generativeUiFences, ...staticPreviewFences]
const generativeUiBlock = new RegExp(String.raw`^ {0,3}(\`{3,}|~{3,})[ \t]*(?:${visualFences.join("|")})(?:[ \t][^\n]*)?\n[\s\S]*?(?:\n {0,3}\1[\`~]*[ \t]*(?=\n|$)|(?![\s\S]))`, "gim")

/** Reply text for the clipboard: visual blocks are left out because they only make sense rendered. */
export function withoutGenerativeUi(text: string) {
  return text.replace(generativeUiBlock, "").replace(/\n{3,}/g, "\n\n").trim()
}
