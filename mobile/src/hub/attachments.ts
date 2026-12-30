import { validateChatAttachments, type ChatAttachment } from "@helios/shared/chatAttachments"
import { PHONE_PATH } from "@helios/shared/phone"
import { randomUUID } from "expo-crypto"
import { Directory, File, Paths } from "expo-file-system"
import { HubError } from "./api"
import type { SavedHub } from "./storage"
import type { DraftAttachment } from "./types"

const copies = new Directory(Paths.document, "helios-outbox")
const drafts = new Directory(Paths.cache, "helios-withdrawn")

// Resolve against today's app container, which can change across iOS launches.
export function localFiles(id: string, items: DraftAttachment[]) {
  return items.map((item, index) => ({ ...item, uri: new File(copies, id, String(index)).uri }))
}

export function saveFiles(id: string, items: DraftAttachment[]) {
  const files = localFiles(id, items)
  new Directory(copies, id).create({ intermediates: true })
  try {
    items.forEach(({ uri }, index) => new File(uri).copySync(new File(files[index].uri)))
    return files
  } catch (error) {
    removeFiles(id)
    throw error
  }
}

export function draftFiles(items: DraftAttachment[]) {
  drafts.create({ idempotent: true })
  return items.map(item => {
    const source = new File(item.uri)
    if (!source.exists) return item
    const file = new File(drafts, randomUUID())
    source.copySync(file)
    return { ...item, uri: file.uri }
  })
}

export function discardDraftFile(item: DraftAttachment) {
  const file = new File(item.uri)
  if (file.parentDirectory.uri === drafts.uri && file.exists) file.delete()
}

export function removeFiles(id: string) {
  const folder = new Directory(copies, id)
  if (folder.exists) folder.delete()
}

export function clearFiles() {
  for (const folder of [copies, drafts]) if (folder.exists) folder.delete()
}

export async function uploadAttachment(hub: SavedHub, item: DraftAttachment): Promise<ChatAttachment> {
  const file = new File(item.uri)
  if (!file.exists || file.size !== item.size) throw new HubError(`Choose ${item.name} again. The saved file is missing or changed.`, 400)
  const url = hub.url + PHONE_PATH + "/attachments?name=" + encodeURIComponent(item.name)
  const { status, body } = await file.upload(url, {
    headers: { Authorization: `Bearer ${hub.token}`, "Content-Type": item.mimeType },
  }).catch(() => { throw new HubError("Couldn’t upload the attachment.", 0) })
  let result: unknown
  try { result = JSON.parse(body) } catch { throw new HubError("Incomplete upload reply.", status === 200 ? 0 : status) }
  if (status !== 200) {
    const error = result && typeof result === "object" && "error" in result ? result.error : undefined
    throw new HubError(typeof error === "string" ? error : "Couldn’t upload the attachment.", status)
  }
  const files = [result]
  try { validateChatAttachments(files) } catch { throw new HubError("Invalid upload reply. Update Helios on both devices.", 400) }
  const [uploaded] = files
  if (uploaded.size !== item.size || uploaded.name !== item.name || uploaded.mimeType !== item.mimeType) {
    throw new HubError("The uploaded file changed. Choose it again.", 400)
  }
  return uploaded
}
