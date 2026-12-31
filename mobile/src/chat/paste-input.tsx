import { requireOptionalNativeModule } from "expo"
import type { TextInputWrapperViewProps } from "expo-paste-input"
import type { ReactNode } from "react"

// Expo Go lacks the native view, and importing it there throws. Its inputs keep plain text paste.
const Wrapper = requireOptionalNativeModule("ExpoPasteInput")
  ? (require("expo-paste-input") as typeof import("expo-paste-input")).TextInputWrapper
  : undefined

/** Lets the system Paste action in the text input inside it deliver images. */
export function PasteInput({ onImages, children }: { onImages?: (uris: string[]) => void; children: ReactNode }) {
  if (!Wrapper || !onImages) return children
  const paste: TextInputWrapperViewProps["onPaste"] = payload => { if (payload.type === "images") onImages(payload.uris) }
  return <Wrapper onPaste={paste}>{children}</Wrapper>
}
