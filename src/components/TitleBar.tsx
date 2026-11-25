import type { ReactNode } from "react"

export function TitleBar({ nativeOverlay, settings, start, children }: {
  nativeOverlay?: boolean
  settings?: boolean
  start: ReactNode
  children: ReactNode
}) {
  return <header className="grid min-h-(--titlebar-height) min-w-0 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 border-b border-border/30 px-3.5 py-[3px] select-none data-settings:gap-2.5 data-settings:border-border/60 max-[690px]:pe-[7px]" data-mac={nativeOverlay || undefined}
    data-settings={settings || undefined} data-tauri-drag-region={nativeOverlay || undefined}>
    <div className="flex min-w-0 items-center gap-2 in-data-mac:ps-[68px]" data-tauri-drag-region={nativeOverlay || undefined}>{start}</div>
    {children}
  </header>
}
