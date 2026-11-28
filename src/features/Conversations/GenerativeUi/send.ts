import { createContext } from "react"

/** Code fence languages that render as generative UI. The rest of the feature loads lazily on first use. */
export const generativeUiFences = ["openui-lang", "openui"]

/** True only inside agent reply text, so user prompts and plans keep fences as code. */
export const GenerativeUiReply = createContext(false)

/** Sends a follow-up from a generative UI component, or is undefined where the chat cannot accept one. */
export const GenerativeUiSend = createContext<((message: string) => void) | undefined>(undefined)

const generativeUiBlock = new RegExp(String.raw`^ {0,3}(\`{3,}|~{3,})[ \t]*(?:${generativeUiFences.join("|")})[ \t]*\n[\s\S]*?(?:\n {0,3}\1[\`~]*[ \t]*(?=\n|$)|(?![\s\S]))`, "gm")

/** Reply text for the clipboard: visual blocks are left out because they only make sense rendered. */
export function withoutGenerativeUi(text: string) {
  return text.replace(generativeUiBlock, "").replace(/\n{3,}/g, "\n\n").trim()
}
