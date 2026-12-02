import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import type { SourceChat } from "@/shared/imports"

/** A read-only view of a native chat's text, for reading before it is imported. */
export function SourceTranscriptDialog({ title, transcript, error, close }: { title: string; transcript?: SourceChat; error?: string; close: () => void }) {
  return <Dialog open onOpenChange={open => { if (!open) close() }}>
    <DialogContent className="max-h-[80vh] overflow-y-auto overscroll-contain sm:max-w-2xl" aria-describedby={undefined}>
      <DialogHeader><DialogTitle className="truncate">{title}</DialogTitle></DialogHeader>
      {!transcript && !error && <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner />Reading the transcript…</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {transcript && <div className="space-y-4 text-sm">
        {transcript.turns.map(turn => <div key={turn.id} className="space-y-2">
          {turn.prompt && <p className="whitespace-pre-wrap rounded-lg bg-muted p-3">{turn.prompt}</p>}
          {turn.parts.map((part, index) => part.type === "text" && part.text ? <p key={index} className="whitespace-pre-wrap">{part.text}</p> : null)}
        </div>)}
        {transcript.gaps.map((gap, index) => <p key={index} className="text-xs text-muted-foreground">{gap}</p>)}
      </div>}
    </DialogContent>
  </Dialog>
}
