import type { ComponentProps } from "react"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

export function IconButton({ label, tooltip = true, children, ...props }: Omit<ComponentProps<typeof Button>, "aria-label"> & { label: string; tooltip?: boolean }) {
  const button = <Button type="button" variant="ghost" size="icon-sm" aria-label={label} {...props}>{children}</Button>
  if (!tooltip) return button

  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  )
}
