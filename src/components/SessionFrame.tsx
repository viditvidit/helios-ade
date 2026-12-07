import type { PropsWithChildren } from "react"

export function SessionRouteFrame({ children }: PropsWithChildren) {
  return <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
}

export function SessionPanelFrame({ children }: PropsWithChildren) {
  return <div data-slot="card" className="group/card flex min-h-0 min-w-0 flex-1 flex-col gap-0 overflow-auto rounded-none bg-transparent py-0 text-sm text-inherit shadow-none ring-1 ring-foreground/10 [--card-spacing:--spacing(4)]">{children}</div>
}
