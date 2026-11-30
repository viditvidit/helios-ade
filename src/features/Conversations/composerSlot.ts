import { createContext } from "react"

/**
 * An element that takes the main chat's composer in place of its transcript footer, such as the floating composer
 * over a full-screen workbench. Side chats keep their own composer.
 */
export const ComposerSlot = createContext<HTMLElement | null>(null)
