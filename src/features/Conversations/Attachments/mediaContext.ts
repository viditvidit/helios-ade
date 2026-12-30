import { createContext } from "react"
import type { SidebarMedia } from "@/features/Sessions"

/** Opens a chat image or video in the right sidebar. Unset where there is no sidebar. */
export const OpenMedia = createContext<((gallery: SidebarMedia[], selected: number) => void) | undefined>(undefined)
