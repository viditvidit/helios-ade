import { localWeb } from "@/shared/localWeb"
import { DashboardSquare01Icon, Home01Icon, Note01Icon, Settings01Icon, Wrench01Icon } from "@hugeicons/core-free-icons"
import { Tooltip } from "radix-ui"
import { HeliosMark } from "@/components/Brand/HeliosMark"
import { Icon } from "@/components/ui/icon"
import { cn } from "@/lib/utils"
import type { Destination } from "./useNavigationHistory"

const destinations = [
  { id: "home" as const, label: "Home", icon: Home01Icon },
  { id: "scratchpads" as const, label: "Scratchpads", icon: Note01Icon },
  { id: "apps" as const, label: "Apps", icon: DashboardSquare01Icon },
  { id: "settings" as const, label: "Settings", icon: Settings01Icon },
] as const

export function DestinationStrip({
  destination,
  select,
  loading,
  nativeOverlay,
  surface,
}: {
  destination: Destination
  select: (next: Destination) => void
  loading: boolean
  nativeOverlay: boolean
  /** Paint the sidebar surface while the Home sidebar is open. */
  surface: boolean
}) {
  const mac = navigator.platform.startsWith("Mac")
  return <nav aria-label="Destinations" className={cn("flex h-full w-12 shrink-0 flex-col text-sidebar-foreground select-none", surface && "bg-sidebar")}>
    {/* Reserved for macOS traffic lights and the unified header row. */}
    <div className="grid h-[44px] shrink-0 place-items-center" data-tauri-drag-region={nativeOverlay || undefined}>
      {localWeb && <HeliosMark cubesOnly size={36} loading={loading} />}
    </div>
    <div className="flex min-h-0 flex-1 flex-col items-center gap-1.5 pt-2 pb-3">
      {!localWeb && <div className="mb-1 grid size-8 shrink-0 place-items-center">
        <HeliosMark cubesOnly size={36} loading={loading} />
      </div>}
      <Tooltip.Provider delayDuration={250}>
        <div className="flex flex-col items-center gap-1.5">
          {destinations.map(({ id, label, icon }) => {
            const active = destination === id
            const tooltip = id === "settings" ? `${label} (${mac ? "⌘," : "Ctrl+,"})` : label
            return <Tooltip.Root key={id}>
              <Tooltip.Trigger asChild>
                <button
                  type="button"
                  aria-label={label}
                  aria-current={active ? "page" : undefined}
                  aria-keyshortcuts={id === "settings" ? "Meta+, Control+," : undefined}
                  data-destination={id}
                  onClick={() => select(id)}
                  className={cn(
                    "grid size-8 shrink-0 place-items-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                    active
                      ? "bg-sidebar-accent text-sidebar-accent-foreground"
                      : "text-muted-foreground hover:bg-[color-mix(in_srgb,var(--sidebar-accent)_75%,var(--sidebar))] hover:text-sidebar-foreground",
                  )}
                >
                  <Icon icon={icon} size={17} />
                </button>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content side="right" sideOffset={8} className="z-50 rounded-lg border border-border/30 bg-popover px-2.5 py-1 text-xs text-popover-foreground shadow-sm">
                  {tooltip}
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>
          })}
        </div>
      </Tooltip.Provider>
      {import.meta.env.DEV && <span role="img" aria-label="Development build" title="Development build" className="mt-auto grid size-8 shrink-0 place-items-center text-muted-foreground">
        <Icon icon={Wrench01Icon} size={16} />
      </span>}
    </div>
  </nav>
}
