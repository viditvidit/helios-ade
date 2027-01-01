import { decodeBase64 } from "@/features/Workbench"
import { terminalFolderKey } from "./workspaceAccess"
import type { WorkspaceAccess } from '@/shared/hosts'
import type { HubClient } from '../client'

export function deviceWorkspace(client: HubClient, scope: { threadId: string; participantId?: string; modelId?: string; hostId?: string; projectFolder?: string; projectDirectory?: string; projectId?: string }, hostId: string, identity: string): WorkspaceAccess {
  const prefix = hostId === "local" ? "/web" : "/devices"
  const polls = new Map<string, { owner: number; stop: () => void }>()
  const attaching = new Map<string, number>()
  const folderKey = scope.projectFolder && terminalFolderKey(scope.projectFolder)
  const terminalId = async (id: unknown) => `${id}_${scope.hostId ? `checkout_${hostId}${folderKey ? "-" + await folderKey : ""}` : scope.participantId ?? hostId}`
  return {
    id: identity,
    fileEditing: true,
    remote: () => true,
    label: () => client.hosts.hosts.find(h => h.id === hostId)?.name ?? 'Device unavailable',
    preview: url => client.api('/devices/preview', { ...scope, url }),
    transfers: {
      existing: (directory, path, files) => client.upload<string[]>({ ...scope, directory, path }, files, true),
      upload: async (id, directory, path, files, replace) => { await client.upload({ ...scope, id, directory, path, replace }, files) },
      download: (id, directory, path) => client.api('/devices/download', { ...scope, id, directory, path }, null),
      progress: id => client.api('/devices/transfer', { id }),
      cancel: async id => { await client.api('/devices/transfer', { id, cancel: true }) },
    },
    editorLocation: directory => client.api('/devices/editor', { ...scope, directory }),
    async invoke<T>(command: string, args: Record<string, unknown>): Promise<T> {
      const sessionId = command.startsWith("terminal_") ? (args.pinned ? String(args.sessionId) : await terminalId(args.sessionId)) : ""
      if (command === 'terminal_attach') {
        polls.get(sessionId)?.stop()
        const owner = Number(args.owner), output = args.output as { onmessage: (event: unknown) => void }
        const emit = (text: string) => output.onmessage({ type: 'data', replay: true, bytes: [...new TextEncoder().encode(text)] })
        attaching.set(sessionId, owner)
        try {
          const { ended } = await client.api<{ ended?: { gap: boolean; bytes: string | number[]; code: number | null } }>(prefix + "/terminal/attach", { ...args, ...scope, sessionId, output: undefined })
          if (attaching.get(sessionId) !== owner) return undefined as T
          if (ended) {
            if (ended.gap) emit("\r\n[Earlier output unavailable]\r\n")
            output.onmessage({ type: "data", replay: true, bytes: typeof ended.bytes === "string" ? decodeBase64(ended.bytes) : ended.bytes })
            output.onmessage({ type: "exit", code: ended.code })
            return undefined as T
          }
        } finally {
          if (attaching.get(sessionId) === owner) attaching.delete(sessionId)
        }
        let replay = args.resumeOnly === true
        let after = 0, disconnected = false
        const controller = new AbortController()
        polls.set(sessionId, { owner, stop: () => controller.abort() })
        const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
        // The device holds each read open until output arrives, so typing echoes without a polling delay.
        void (async () => {
          while (polls.get(sessionId)?.owner === owner) {
            const started = Date.now()
            try {
              const result = await client.api<{ events: { sequence: number; type: string }[]; gap: boolean }>(prefix + "/terminal/read", { sessionId, owner, after, wait: 20_000 },
                AbortSignal.any([controller.signal, AbortSignal.timeout(70_000)]))
              if (polls.get(sessionId)?.owner !== owner) return
              if (disconnected) emit('\r\n[Device reconnected]\r\n')
              if (result.gap) emit('\r\n[Earlier output unavailable]\r\n')
              disconnected = false
              for (const event of result.events) {
                output.onmessage(replay && event.type === "data" ? { ...event, replay: true } : event)
                after = event.sequence
                if (event.type === "exit") { polls.delete(sessionId); return }
              }
              replay = false
              // Runtimes that predate long reads answer immediately, so keep their one-second cadence.
              if (!result.events.length && Date.now() - started < 500) await pause(1000)
            } catch (error) {
              if (controller.signal.aborted || polls.get(sessionId)?.owner !== owner) return
              if (String(error).includes("Terminal owner unavailable")) {
                polls.delete(sessionId)
                output.onmessage({ type: "exit", code: null })
                return
              }
              if (!disconnected) emit('\r\n[Device disconnected; reconnecting. Input is not replayed.]\r\n')
              disconnected = true
              await pause(1000)
            }
          }
        })()
        return undefined as T
      }
      if (command === 'terminal_control') {
        const action = args.action as { kind: string }, poll = polls.get(sessionId)
        if (poll && poll.owner === args.owner && ['detach', 'close'].includes(action.kind)) { poll.stop(); polls.delete(sessionId) }
        return client.api<T>(prefix + "/terminal/control", { ...args, sessionId, id: crypto.randomUUID() })
      }
      if (command === 'terminal_status') return client.api<T>(prefix + "/terminal/status", { sessionId, owner: args.owner })
      return client.api<T>(prefix + "/workspace", { ...args, ...scope, command, ...(command === 'project_git_action' ? { id: crypto.randomUUID() } : {}) }, command === 'project_save_file' ? null : undefined)
    },
  }
}
