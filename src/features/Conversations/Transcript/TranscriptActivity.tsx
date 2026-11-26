import { ArrowRight01Icon } from "@hugeicons/core-free-icons"
import type { ComponentProps, ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"

const rowClass = "flex min-h-7 items-center justify-start gap-2 border-0 bg-transparent px-0 py-1 font-normal text-muted-foreground"

export function ActivityStatus({ children }: { children: ReactNode }) {
  return <div className={rowClass}>{children}</div>
}

export function ActivityRow({ label, leading, trailing, ...props }: Omit<ComponentProps<typeof Button>, "children" | "variant"> & {
  label: ReactNode
  leading?: ReactNode
  trailing?: ReactNode
}) {
  return <Button type="button" variant="ghost" className={`${rowClass} w-full min-w-0 max-w-full hover:bg-transparent hover:text-foreground focus-visible:bg-transparent focus-visible:text-foreground aria-expanded:bg-transparent data-[state=open]:bg-transparent data-[state=open]:text-foreground`} {...props}>
    {leading ?? <Icon icon={ArrowRight01Icon} className="group-data-[state=open]/button:rotate-90" />}
    <span className="min-w-0 flex-1 truncate text-left group-focus-visible/button:underline group-focus-visible/button:underline-offset-[3px]">{label}</span>
    {trailing}
  </Button>
}
