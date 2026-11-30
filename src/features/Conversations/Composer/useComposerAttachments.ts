import { useRef, useState } from "react"
import { attachmentBytes, attachmentLimit, attachmentMimeTypes, validateChatAttachments } from "@/shared/chatAttachments"
import type { ChatAttachment } from "@/shared/chatAttachments"
import { rasterMimeType } from "@/shared/chatImages"
import type { WorkspaceRunner } from "@/shared/runner"
import type { SessionEdit } from "@/features/Sessions"

const imageExtensions = { "image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp" }
const textFile = /\.(?:txt|md|csv|json|yaml|yml|xml|log|ts|tsx|js|py|rs|css|html)$/i
export const attachmentAccept = ".png,.jpg,.jpeg,.gif,.webp,text/*,.txt,.md,.csv,.json,.yaml,.yml,.xml,.log,.ts,.tsx,.js,.py,.rs,.css,.html"

function fileType(file: File): ChatAttachment["mimeType"] {
  const type = attachmentMimeTypes.find(type => type !== "text/plain" && type === file.type)
  if (type) return type
  if (!file.type || file.type === "application/octet-stream") {
    const suffix = /\.(png|jpe?g|gif|webp)$/i.exec(file.name)?.[1].toLowerCase()
    if (suffix === "jpg") return "image/jpeg"
    const byName = attachmentMimeTypes.find(type => type === "image/" + suffix)
    if (byName) return byName
  }
  if (file.type.startsWith("text/") || textFile.test(file.name)) return "text/plain"
  throw new Error(`${file.name} is unsupported. Choose a text file or a PNG, JPEG, GIF, or WebP image.`)
}

export function useComposerAttachments(files: ChatAttachment[], upload: WorkspaceRunner["uploadAttachment"], edit: (update: SessionEdit) => void, imagesAllowed: boolean) {
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  async function add(incoming: File[], pasted = false) {
    if (!upload || !incoming.length || pending.current) return
    pending.current = true
    setBusy(true)
    setError("")
    try {
      if (files.length + incoming.length > attachmentLimit) throw new Error(`Attach up to ${attachmentLimit} files per message.`)
      if ([...files, ...incoming].reduce((total, file) => total + file.size, 0) > attachmentBytes) throw new Error(`Attachments can total up to ${attachmentBytes / 1024 / 1024} MiB per message.`)
      const prepared = incoming.map(file => {
        const mimeType = fileType(file)
        if (mimeType !== "text/plain" && !imagesAllowed) throw new Error("The selected agent does not accept image attachments.")
        const name = pasted && mimeType !== "text/plain" && !/\.(?:png|jpe?g|gif|webp)$/i.test(file.name)
          ? "Pasted image" + imageExtensions[mimeType] : file.name
        return { file, name: name.replace(/[\x00-\x1f\x7f/\\]/g, "_").slice(0, 255), mimeType }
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
      edit(current => ({ draftAttachments: [...(current.draftAttachments ?? []), ...added] }))
    } catch (error) { setError(error instanceof Error ? error.message : String(error)) }
    finally { pending.current = false; setBusy(false) }
  }
  function remove(index: number) {
    setError("")
    edit(current => ({ draftAttachments: current.draftAttachments?.filter((_, position) => index !== position) }))
  }
  let selectionError = ""
  try { validateChatAttachments(files) }
  catch (error) { selectionError = error instanceof Error ? error.message : String(error) }
  return { add, remove, busy, error, selectionError }
}
