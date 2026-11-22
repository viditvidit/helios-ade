import type { ComponentProps } from "react"
import { Button } from "@/components/ui/button"

export function IconButton({ label, children, ...props }: Omit<ComponentProps<typeof Button>, "aria-label"> & { label: string }) {
  return <Button type="button" variant="ghost" size="icon-sm" aria-label={label} {...props}>{children}</Button>
}
