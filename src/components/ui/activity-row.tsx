import { ArrowRight01Icon } from "@hugeicons/core-free-icons"
import type { ComponentProps, ReactNode } from "react"
import { Button } from "./button"
import { Icon } from "./icon"
import { cn } from "@/lib/utils"

type ActivityRowProps = Omit<ComponentProps<typeof Button>, "children" | "variant"> & {
  label: string
  trailing?: ReactNode
}

export function ActivityRow({ label, trailing, className, ...props }: ActivityRowProps) {
  return (
    <Button type="button" variant="ghost" className={cn("activity-row group w-full", className)} {...props}>
      <Icon icon={ArrowRight01Icon} className="text-muted-foreground group-data-[state=open]:rotate-90" />
      <span className="min-w-0 flex-1 truncate text-left">{label}</span>
      {trailing}
    </Button>
  )
}
