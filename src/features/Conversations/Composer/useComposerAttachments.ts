import { useRef, useState } from "react"
import { downsampleImage, imageUrlCache, thumbnailMaxSide } from "../Attachments/imagePreview"
import { attachmentBytes, attachmentLimit, validateChatAttachments } from "@/shared/chatAttachments"
import type { ChatAttachment } from "@/shared/chatAttachments"
import { rasterImageMimeType, rasterMimeType, sanitizeAttachmentName } from "@/shared/chatImages"
import type { WorkspaceRunner } from "@/shared/runner"
import type { SessionEdit } from "@/features/Sessions"

const textFile = /\.(?:txt|md|csv|json|yaml|yml|xml|log|ts|tsx|js|py|rs|css|html)$/i
export const attachmentAccept = ".png,.jpg,.jpeg,.gif,.webp,text/*,.txt,.md,.csv,.json,.yaml,.yml,.xml,.log,.ts,.tsx,.js,.py,.rs,.css,.html"

function fileType(file: File): ChatAttachment["mimeType"] {
  const image = rasterImageMimeType(file.type, file.name)
  if (image) return image
  if (file.type.startsWith("text/") || textFile.test(file.name)) return "text/plain"
  throw new Error(`${file.name} is unsupported. Choose a text file or a PNG, JPEG, GIF, or WebP image.`)
}

export function useFileAttachments(
  files: ChatAttachment[],
  upload: WorkspaceRunner["uploadAttachment"],
  update: (change: (current: ChatAttachment[]) => ChatAttachment[]) => void,
  imagesAllowed: boolean,
) {
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  async function add(incoming: File[], pasted = false) {
    if (!upload || !incoming.length || pending.current) return "Attachments are unavailable right now."
    pending.current = true
    setBusy(true)
    setError("")
    try {
      if (files.length + incoming.length > attachmentLimit) throw new Error(`Attach up to ${attachmentLimit} files per message.`)
      if ([...files, ...incoming].reduce((total, file) => total + file.size, 0) > attachmentBytes) throw new Error(`Attachments can total up to ${attachmentBytes / 1024 / 1024} MiB per message.`)
      const prepared = incoming.map(file => {
        const mimeType = fileType(file)
        if (mimeType !== "text/plain" && !imagesAllowed) throw new Error("The selected agent does not accept image attachments.")
        const name = sanitizeAttachmentName(file.name, mimeType === "text/plain" ? undefined : mimeType, pasted)
        return { file, name, mimeType }
      })
      validateChatAttachments(prepared.map(({ file, name, mimeType }) => ({ hash: "0".repeat(64), name, mimeType, size: file.size })))
      for (const { file, name, mimeType } of prepared) {
        if (mimeType === "text/plain") {
          let text: string
          try { text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()) }
          catch { throw new Error(`${name} must be a UTF-8 text file.`) }
          if (text.includes("\0")) throw new Error(`${name} must be a UTF-8 text file.`)
        } else if (rasterMimeType(new Uint8Array(await file.slice(0, 12).arrayBuffer())) !== mimeType) {
          throw new Error(`${name} does not match its image format.`)
        }
      }
      const added = await Promise.all(prepared.map(({ file, name, mimeType }) => upload(file, name, mimeType)))
      validateChatAttachments(added)
      // Warm thumbnail URLs from the local files so newly pasted images paint immediately without a Loading flash.
      const warmed = await Promise.all(added.map((item, index) => item.mimeType === "text/plain" ? undefined : (() => {
        const handle = imageUrlCache.acquire(`att:${item.hash}:${thumbnailMaxSide}`, () => downsampleImage(prepared[index].file, thumbnailMaxSide))
        return handle.promise.catch(() => {}).then(() => handle)
      })()))
      update(current => [...current, ...added])
      window.setTimeout(() => { for (const handle of warmed) handle?.release() }, 500)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      setError(message)
      return message
    }
    finally { pending.current = false; setBusy(false) }
  }
  function remove(index: number) {
    setError("")
    update(current => current.filter((_, position) => index !== position))
  }
  let selectionError = ""
  try { validateChatAttachments(files) }
  catch (error) { selectionError = error instanceof Error ? error.message : String(error) }
  return { add, remove, busy, error, selectionError }
}

export function useComposerAttachments(files: ChatAttachment[], upload: WorkspaceRunner["uploadAttachment"], edit: (update: SessionEdit) => void, imagesAllowed: boolean) {
  return useFileAttachments(files, upload, update => edit(current => ({ draftAttachments: update(current.draftAttachments ?? []) })), imagesAllowed)
}
