import { useEffect, useState } from "react"
import { Cancel01Icon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Icon } from "@/components/ui/icon"
import { FileTypeIcon } from "@/features/Workbench"
import type { ChatAttachment } from "@/shared/chatAttachments"
import type { WorkspaceRunner } from "@/shared/runner"
import { ChatImage } from "./ChatImage"

function TextAttachment({ file, read }: { file: ChatAttachment; read?: WorkspaceRunner["readAttachment"] }) {
  const [open, setOpen] = useState(false)
  const [result, setResult] = useState<{ text: string } | { error: string }>()
  useEffect(() => {
    if (!open || !read) return
    let active = true
    void read(file.hash).then(blob => blob.text()).then(text => {
      if (active) setResult({ text })
    }, () => {
      if (active) setResult({ error: "Attachment is unavailable." })
    })
    return () => { active = false }
  }, [open, read, file.hash])

  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild><Button type="button" size="sm" variant="ghost" disabled={!read} className="min-w-0 justify-start">
      <FileTypeIcon path={file.name} /><span className="truncate">{file.name}</span>
    </Button></DialogTrigger>
    <DialogContent aria-describedby={undefined} className="sm:max-w-[min(92vw,56rem)]">
      <DialogTitle className="truncate pr-8">{file.name}</DialogTitle>
      {result && "text" in result
        ? <pre className="max-h-[70dvh] overflow-auto rounded-md bg-muted p-3 text-xs whitespace-pre-wrap wrap-anywhere">{result.text}</pre>
        : <p role="status" className="text-muted-foreground">{result?.error ?? "Loading attachment…"}</p>}
    </DialogContent>
  </Dialog>
}

export function ChatAttachments({ files, read, remove, onImageOpen }: {
  files: ChatAttachment[]; read?: WorkspaceRunner["readAttachment"]; remove?: (index: number) => void; onImageOpen?: (index: number) => void
}) {
  if (!files.length) return null
  return <ul aria-label="Attachments" className={`flex flex-wrap items-center gap-2 ${remove ? "px-3 pt-2" : "justify-end"}`}>
    {files.map((file, index) => <li key={file.hash + ":" + index} className="relative flex min-w-0 max-w-full items-center rounded-lg border border-border/30 bg-card">
      {file.mimeType === "text/plain" ? <TextAttachment file={file} read={read} />
        : <div className="grid h-18 w-24 max-w-full place-items-center">
          <ChatImage source={file.hash} alt={file.name} attachment={file.mimeType} readAttachment={read} thumbnail expandable={!onImageOpen} onOpen={onImageOpen && (() => onImageOpen(index))} />
        </div>}
      {remove && <Button type="button" size="icon-xs" variant="outline" className={file.mimeType === "text/plain" ? "mr-1" : "absolute right-1 top-1"}
        aria-label={`Remove ${file.name}`} onClick={() => remove(index)}><Icon icon={Cancel01Icon} /></Button>}
    </li>)}
  </ul>
}
