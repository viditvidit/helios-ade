import { terminalFolderKey } from "./workspaceAccess"
import type { WorkspaceAccess } from '@/shared/hosts'
import type { HubClient } from '../client'

export function deviceWorkspace(client: HubClient, scope: { threadId: string; participantId?: string; modelId?: string; hostId?: string; projectFolder?: string; projectDirectory?: string; projectId?: string }, hostId: string, identity: string): WorkspaceAccess {
  const polls = new Map<string, { owner: number; timer: ReturnType<typeof setInterval> }>()
  const attaching = new Map<string, number>()
  const folderKey = scope.projectFolder && terminalFolderKey(scope.projectFolder)
  const terminalId = async (id: unknown) => `${id}_${scope.hostId ? `checkout_${hostId}${folderKey ? "-" + await folderKey : ""}` : scope.participantId ?? hostId}`
  return {
    id: identity,
    remote: () => true,
    label: () => client.hosts.hosts.find(h => h.id === hostId)?.name ?? 'Device unavailable',
    preview: url => client.api('/devices/preview', { ...scope, url }),
    async invoke<T>(command: string, args: Record<string, unknown>): Promise<T> {
      const sessionId = command.startsWith("terminal_") ? (args.pinned ? String(args.sessionId) : await terminalId(args.sessionId)) : ""
      if (command === 'terminal_attach') {
        const old = polls.get(sessionId); if (old) clearInterval(old.timer)
        const owner = Number(args.owner), output = args.output as { onmessage: (event: unknown) => void }
        attaching.set(sessionId, owner)
        try {
          await client.api('/devices/terminal/attach', { ...args, ...scope, sessionId, output: undefined })
          if (attaching.get(sessionId) !== owner) return undefined as T
        } finally {
          if (attaching.get(sessionId) === owner) attaching.delete(sessionId)
        }
        let replay = args.resumeOnly === true
        let after = 0, busy = false, disconnected = false
        const refresh = async () => {
          if (busy) return
          busy = true
          try {
            const result = await client.api<{ events: { sequence: number; type: string }[]; gap: boolean }>('/devices/terminal/read', { sessionId, owner, after })
            if (polls.get(sessionId)?.owner !== owner) return
            if (result.gap || disconnected) output.onmessage({ type: 'data', replay: true, bytes: [...new TextEncoder().encode(disconnected ? '\r\n[Device reconnected]\r\n' : '\r\n[Earlier output unavailable]\r\n')] })
            disconnected = false
            for (const event of result.events) { output.onmessage(replay && event.type === "data" ? { ...event, replay: true } : event); after = event.sequence }
            replay = false
          } catch {
            if (!disconnected && polls.get(sessionId)?.owner === owner) output.onmessage({ type: 'data', replay: true, bytes: [...new TextEncoder().encode('\r\n[Device disconnected; reconnecting. Input is not replayed.]\r\n')] })
            disconnected = true
          } finally { busy = false }
        }
        polls.set(sessionId, { owner, timer: setInterval(() => void refresh(), 1000) }); void refresh()
        return undefined as T
      }
      if (command === 'terminal_control') {
        const action = args.action as { kind: string }, poll = polls.get(sessionId)
        if (poll && poll.owner === args.owner && ['detach', 'close'].includes(action.kind)) { clearInterval(poll.timer); polls.delete(sessionId) }
        return client.api<T>('/devices/terminal/control', { ...args, sessionId, id: crypto.randomUUID() })
      }
      return client.api<T>('/devices/workspace', { ...args, ...scope, command, ...(command === 'project_git_action' ? { id: crypto.randomUUID() } : {}) })
    },
  }
}
