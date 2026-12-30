import { useEffect, useEffectEvent, useMemo, useState } from "react"
import { checkoutAccess } from "@/features/Hub"
import { summaryOf, type Session } from "@/features/Sessions"
import type { ProjectFolder } from "@/shared/hub"
import type { WorkspaceComputer } from "@/shared/hosts"
import type { WorkspaceRunner } from "@/shared/runner"

export function useSideChatRoute({ chat, runner, projectId, directory, projectFolders, selectedHost, delegatedDirectory }: {
  chat?: Session
  runner?: WorkspaceRunner
  projectId?: string
  directory?: string
  projectFolders: ProjectFolder[]
  selectedHost?: string
  delegatedDirectory?: string
}) {
  const [attempt, setAttempt] = useState(0)
  const [resolved, setResolved] = useState<{ key: string; computer?: WorkspaceComputer; error?: string }>()
  const worktree = chat && runner?.chatWorktree?.(chat.id)
  const explicitHost = delegatedDirectory || worktree ? undefined : selectedHost
  const follow = explicitHost === undefined
  const chatId = chat?.id
  const participant = chat?.participantId ?? (chat && summaryOf(chat).lastTurn?.participantId)
  const key = JSON.stringify([projectId, directory, projectFolders, chatId, explicitHost, delegatedDirectory, worktree?.directory, worktree?.state, attempt,
    follow && [participant, chat?.modelId, (chat && summaryOf(chat).lastTurn?.id)]])

  const resolve = useEffectEvent(async () => {
    if (!chatId || !directory || !projectId) return
    if (follow && runner?.computerFor) return runner.computerFor(directory, chatId, participant, chat?.modelId)
    if (delegatedDirectory) throw new Error("Connect to the hub to load this delegated chat’s computer.")
    const hostId = explicitHost ?? projectFolders[0]?.hostId ?? "local"
    const kind = hostId === "local" ? "local" : "device"
    const rows = await runner?.computers?.(projectId, kind === "device" ? hostId : undefined)
    const row = rows?.find(computer => computer.id === hostId)
    const registered = projectFolders.filter(folder => folder.hostId === hostId).map(folder => folder.directory)
    const mapped = row?.folders ?? (row?.directory ? [row.directory] : [])
    const folders = [...new Set([...registered, ...mapped])]
    const folder = (runner?.lastCheckout?.(chatId, hostId, folders) || folders.find(folder => folder === row?.directory) || folders[0]) ?? ""
    const available = !!folder && (row?.available ?? kind === "local")
    const filesAvailable = !!folder && (row?.filesAvailable ?? row?.available ?? kind === "local")
    return { id: hostId, kind, name: row?.name ?? (kind === "local" ? "This computer" : runner?.computerName?.(hostId) ?? hostId),
      directory: folder, projectDirectory: directory, projectFolder: folder, projectId, folders, available, filesAvailable, readiness: row?.readiness } satisfies WorkspaceComputer
  })

  useEffect(() => {
    if (!chatId) return
    let current = true
    void resolve().then(computer => {
      if (current) setResolved({ key, computer })
    }, error => {
      if (current) setResolved({ key, error: error instanceof Error ? error.message : String(error) })
    })
    return () => { current = false }
  }, [chatId, key, runner])

  const route = resolved?.key === key ? resolved : undefined
  const computer = route?.computer
  const filesAccessible = Boolean(computer && (computer.filesAvailable ?? computer.available))
  const access = useMemo(() => {
    if (!chatId || !filesAccessible || !computer || !directory) return
    return runner?.workspaceFor?.(chatId, participant, chat?.modelId, computer) ??
      checkoutAccess(runner, { computerId: computer.id, directory: computer.directory }, directory, projectId)
  }, [chatId, filesAccessible, computer, directory, projectId, runner, participant, chat?.modelId])
  const checkouts = useMemo(() => {
    if (!filesAccessible || !computer || !access || !directory) return []
    const folders = delegatedDirectory || worktree ? [computer.directory] : [...new Set([computer.directory, ...computer.folders ?? []])]
    return folders.flatMap(folder => {
      const root = { computerId: computer.id, directory: folder }
      const owner = folder === computer.directory ? access : checkoutAccess(runner, root, directory, projectId)
      return owner ? [{ root, access: owner }] : []
    })
  }, [filesAccessible, computer, access, directory, projectId, runner, delegatedDirectory, worktree])
  const error = route?.error ?? (computer?.available === false ? `${computer.name} is unavailable. Reconnect it or choose another computer.` : undefined)
  return { computer, access, checkouts, error, retry: () => setAttempt(value => value + 1) }
}
