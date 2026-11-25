import type { ReactNode } from "react"

export function ToolOutput({ label, children }: { label: string; children: ReactNode }) {
  return <pre tabIndex={0} aria-label={label}
    className="ms-[7px] max-h-[300px] overflow-auto border-s py-1 ps-3 font-mono text-[12px]/[1.6] whitespace-pre-wrap wrap-anywhere text-foreground focus-visible:border-foreground">
    {children}
  </pre>
}
