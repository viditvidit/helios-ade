import { Group, Panel, Separator } from "react-resizable-panels"
import type { ComponentProps } from "react"

export { Panel as ResizablePanel }

export function ResizableGroup(props: ComponentProps<typeof Group>) {
  return <Group disableCursor {...props} />
}

export function ResizeHandle(props: ComponentProps<typeof Separator>) {
  return <Separator className="pane-resize-handle" {...props} />
}
