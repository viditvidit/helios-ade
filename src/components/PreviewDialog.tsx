import { Cancel01Icon } from "@hugeicons/core-free-icons"
import { cn } from "cn"
import { Dialog as DialogPrimitive } from "radix-ui"
import type { ComponentProps, ReactNode } from "react"
import { IconButton } from "@/components/IconButton"
import { DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Icon } from "@/components/ui/icon"

/** The expanded view of a preview: title, controls, and Close share one row above an edge-to-edge stage. */
export function PreviewDialogContent({ title, controls, children, className, ...props }: { title: string; controls: ReactNode } & Omit<ComponentProps<typeof DialogContent>, "title">) {
  return <DialogContent aria-describedby={undefined} showCloseButton={false} {...props}
    className={cn("@container flex max-h-[92dvh] flex-col gap-0 overflow-hidden bg-background p-0 motion-reduce:animate-none sm:max-w-[min(92vw,72rem)]", className)}>
    <div className="flex shrink-0 items-start gap-1 border-b border-border/30 py-2 ps-4 pe-2">
      <div className="flex min-h-7 min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
        <DialogTitle className="min-w-0 flex-1 basis-32 truncate text-sm leading-5" title={title}>{title}</DialogTitle>
        {controls}
      </div>
      <DialogPrimitive.Close asChild>
        <IconButton label="Close" title="Close" className="text-muted-foreground hover:text-foreground"><Icon icon={Cancel01Icon} /></IconButton>
      </DialogPrimitive.Close>
    </div>
    <div className="h-[78dvh] min-h-0">{children}</div>
  </DialogContent>
}
