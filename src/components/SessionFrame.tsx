import type { PropsWithChildren } from "react"
import { Card } from "@/components/ui/card"

export function SessionRouteFrame({ children }: PropsWithChildren) {
  return <div className="session-route-frame">{children}</div>
}

export function SessionPanelFrame({ children }: PropsWithChildren) {
  return <Card className="session-panel-frame gap-0 py-0">{children}</Card>
}
