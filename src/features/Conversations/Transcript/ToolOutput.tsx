import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import type { ToolPart } from "@/shared/runner"

/** Reads a tool output that the transcript page trimmed, by its turn and part position. */
export const ToolOutputSource = createContext<((turnId: string, position: number) => Promise<string>) | undefined>(undefined)

const outputClass = "ms-[7px] max-h-[300px] overflow-auto border-s py-1 ps-3 font-mono text-[12px]/[1.6] whitespace-pre-wrap wrap-anywhere text-foreground focus-visible:border-foreground"

export function ToolOutput({ label, omitted, children }: { label: string; omitted?: ToolPart["outputOmitted"]; children: ReactNode }) {
  const read = useContext(ToolOutputSource)
  const [full, setFull] = useState<{ text?: string; error?: string }>()
  const turnId = omitted?.turnId, position = omitted?.position
  useEffect(() => {
    if (!read || turnId === undefined || position === undefined) return
    let current = true
    read(turnId, position).then(text => { if (current) setFull({ text }) }, error => { if (current) setFull({ error: String(error) }) })
    return () => { current = false }
  }, [read, turnId, position])
  return <>
    <pre tabIndex={0} aria-label={label} aria-busy={omitted && read && !full ? true : undefined} className={outputClass}>{full?.text ?? children}</pre>
    {omitted && full?.text === undefined && <p className="ms-[7px] ps-3 text-xs text-muted-foreground">
      {full?.error ? `Showing the start and end of this output. ${full.error}` : read ? "Loading the full output…" : "Showing the start and end of this output."}
    </p>}
  </>
}
