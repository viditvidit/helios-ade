import { invoke } from "@tauri-apps/api/core"

export type ScreenshotDestination = "copy" | "save" | "attach"

export async function captureScreenshot(sessionId: string, destination: ScreenshotDestination, attach?: (file: File) => Promise<void>) {
  // A save sheet can stay open indefinitely. Don't block layout or other tabs behind it.
  const value = await invoke<string | null>("browser_control", { sessionId, action: { kind: "screenshot", destination } })
  if (value === null) return ""
  if (destination === "copy") return "Copied"
  if (destination === "save") return "Saved"
  if (!attach) throw new Error("The chat cannot accept images.")
  const png = Uint8Array.from(atob(value), char => char.charCodeAt(0))
  await attach(new File([png], "Screenshot.png", { type: "image/png" }))
  return "Attached"
}
