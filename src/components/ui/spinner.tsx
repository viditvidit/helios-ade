import { cn } from "cn"
import { Loading03Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"

function Spinner({ className, ...props }: Omit<React.ComponentProps<typeof Icon>, "icon">) {
  return (
    <Icon icon={Loading03Icon} aria-hidden={false} data-slot="spinner" role="status" aria-label="Loading" className={cn("size-4 animate-spin", className)} {...props} />
  )
}

export { Spinner }
