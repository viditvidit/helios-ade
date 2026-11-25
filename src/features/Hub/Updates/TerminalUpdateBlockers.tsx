import { Button } from "@/components/ui/button"
import type { SavedTerminalTab } from "@/features/Terminal"
import { isTerminalUpdateBlocker, type Device } from "@/shared/devices"

export function TerminalUpdateBlockers({ device, savedTabs }: { device: Device; savedTabs: SavedTerminalTab[] }) {
  const open = device.openTerminals ?? []
  if (!open.length && !device.updateBlockers?.some(isTerminalUpdateBlocker)) return null
  const tabs = savedTabs.filter(tab => tab.computerId === device.hostId)
  const locations = [...new Map(open.map(terminal => [terminal.sessionId ?? terminal.directory, terminal])).values()]

  return <div className="space-y-2 p-3 text-sm">
    <h4 className="font-medium">Open terminals blocking this update</h4>
    {!locations.length && <p className="text-muted-foreground">The device did not report the terminal folder.</p>}
    <ul className="space-y-2">
      {locations.map(terminal => {
        const matches = tabs.filter(tab => terminal.sessionId ? tab.sessionId === terminal.sessionId : tab.directory === terminal.directory)
        return <li key={terminal.sessionId ?? terminal.directory} className="space-y-1">
          <code className="block wrap-anywhere text-xs text-muted-foreground">{terminal.directory}</code>
          {matches.length > 0 && !terminal.sessionId && <p className="text-xs text-muted-foreground">Saved tabs in this folder</p>}
          {matches.map(tab => <TerminalLink key={tab.sessionId} tab={tab} />)}
        </li>
      })}
      {!locations.length && tabs.length > 0 && <li className="space-y-1">
        <p className="text-xs text-muted-foreground">Saved tabs on this computer</p>
        {tabs.map(tab => <div key={tab.sessionId}>
          <code className="block wrap-anywhere text-xs text-muted-foreground">{tab.directory}</code>
          <TerminalLink tab={tab} />
        </div>)}
      </li>}
    </ul>
  </div>
}

function TerminalLink({ tab }: { tab: SavedTerminalTab }) {
  return <div className="flex flex-wrap items-center justify-between gap-2">
    <span className="min-w-0 wrap-anywhere">{tab.project} · {tab.chat}</span>
    <Button size="xs" variant="outline" onClick={tab.open}>Open terminal</Button>
  </div>
}
