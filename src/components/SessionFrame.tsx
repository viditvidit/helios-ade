import type { PropsWithChildren } from "react"
import { Card } from "@/components/ui/card"

export function SessionRouteFrame({ children }: PropsWithChildren) {
  return <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
}

export function SessionPanelFrame({ children }: PropsWithChildren) {
  return <Card className="min-h-0 min-w-0 flex-1 overflow-auto rounded-none bg-transparent text-inherit shadow-none gap-0 py-0">{children}</Card>
}
