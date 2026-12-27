import { createContext } from "react"
import type { ReplyMedia } from "@/shared/replyMedia"

/** Opens an agent's image or video in the right sidebar. Unset where there is no sidebar. */
export const OpenMedia = createContext<((file: ReplyMedia) => void) | undefined>(undefined)
