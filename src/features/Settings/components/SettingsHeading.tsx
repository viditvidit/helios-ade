import type { ComponentProps } from "react"

export function SettingsHeading(props: ComponentProps<"h2">) {
  return <h2 tabIndex={-1} className="scroll-mt-5 text-[28px] font-semibold tracking-[-.025em] outline-none" {...props} />
}
