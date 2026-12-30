import { invoke, isTauri } from "@tauri-apps/api/core"

/** Saves to Downloads and returns the path, or nothing in a browser, which handles the download itself. */
export async function saveToDownloads(name: string, blob: Blob) {
  if (isTauri()) return invoke<string>("save_chat_media", new Uint8Array(await blob.arrayBuffer()), {
    headers: { name: JSON.stringify(name).replace(/[^\x20-\x7e]/g, char => "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0")) },
  })
  const url = URL.createObjectURL(blob)
  Object.assign(document.createElement("a"), { href: url, download: name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
