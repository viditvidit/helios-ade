import { useEffect, useEffectEvent, useRef, useState } from "react"
import { usePublishNotices, type ChatNotice } from "@/shared/ChatNotices"
import { moveRunning, type ChatMoveView } from "@/shared/chatMove"
import { modelRunsOn } from "@/shared/devices"
import type { WorkspaceComputer } from "@/shared/hosts"
import type { WorkspaceRunner } from "@/shared/runner"
import type { Session } from "@/features/Sessions"

function moveStatus(move: ChatMoveView, destination: string) {
  if (move.state === "capturing") return "Capturing commits and edits…"
  if (move.state === "sending") return `Sending the code to ${destination}…`
  if (move.state === "unpacking") return `Creating and verifying the worktree on ${destination}…`
  if (move.state === "uncertain") return `Helios could not confirm whether the move to ${destination} finished. ${move.error ?? ""}`.trim()
  return move.error ?? "The move failed. The chat stayed on its original computer."
}

export function useChatMoves({ runner, connecting, owns, title, computerName, apply }: {
  runner?: WorkspaceRunner
  connecting: boolean
  owns: (id: string) => boolean
  title: (id: string) => string
  computerName: (id: string) => string
  apply: (move: ChatMoveView) => boolean
}) {
  const access = runner?.chatMoves
  const moves = access?.views().filter(move => owns(move.threadId)) ?? []
  const [confirmKeep, setConfirmKeep] = useState<string>()
  const [preparing, setPreparing] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState<ChatNotice>()
  usePublishNotices("chat-switch", notice ? [{ ...notice, dismiss: () => setNotice(undefined) }] : [])
  const report = (text: string) => setNotice({ id: "chat-switch", tone: "error", text })
  const applied = useRef(new Set<string>())
  const applyMoves = useEffectEvent(() => {
    for (const move of moves) {
      if (move.state !== "done" || applied.current.has(move.id) || !apply(move)) continue
      applied.current.add(move.id)
      void access?.dismiss(move.id).catch(() => { /* The hub drops it with the chat's next move. */ })
    }
  })
  const finished = moves.filter(move => move.state === "done").map(move => move.id).join()
  useEffect(() => { if (finished && !connecting) applyMoves() }, [finished, connecting])

  usePublishNotices("chat-prepare", Object.entries(preparing)
    .filter(([id]) => !moves.some(move => move.threadId === id && moveRunning(move.state)))
    .map(([id, name]) => ({ id: `prepare-${id}`, tone: "info", busy: true, text: `“${title(id)}” — Checking the checkout on ${name}…` })))
  usePublishNotices("chat-moves", moves.filter(move => move.state !== "done").map(move => {
    const settle = (action: (id: string) => Promise<void>) => () => void action(move.id).catch(error => report(error instanceof Error ? error.message : String(error)))
    if (move.state === "uncertain" && access && confirmKeep === move.id) return {
      id: `move-${move.id}`, tone: "warning",
      text: `Keep “${title(move.threadId)}” on ${computerName(move.sourceId)}? A copy may remain on ${computerName(move.destinationId)}. Helios will stop checking it.`,
      action: { label: "Confirm", run: settle(access.keepOriginal) },
      dismissLabel: "Cancel", dismiss: () => setConfirmKeep(undefined),
    }
    return { id: `move-${move.id}`, busy: moveRunning(move.state), tone: moveRunning(move.state) ? "info" as const : move.state === "uncertain" ? "warning" as const : "error" as const,
      text: `“${title(move.threadId)}” — ${moveStatus(move, computerName(move.destinationId))}`,
      action: move.state === "uncertain" && access ? { label: "Check", run: settle(access.check) } : undefined,
      dismissLabel: move.state === "uncertain" ? "Keep on original computer" : undefined,
      dismiss: move.state === "uncertain" && access ? () => setConfirmKeep(move.id) : move.state === "failed" && access ? settle(access.dismiss) : undefined }
  }))

  function switchingTo(id: string) {
    const move = moves.find(move => move.threadId === id && moveRunning(move.state))
    return move ? computerName(move.destinationId) : preparing[id]
  }

  async function moveChat(chat: Session, target: WorkspaceComputer, preferred?: string) {
    if (switchingTo(chat.id)) return
    if (!access || connecting) return report("Connect to the hub before switching computers.")
    const models = runner?.models ?? []
    const current = models.find(model => model.id === chat.modelId)
    const accounts = target.readiness?.accountIds
    const available = models.filter(model => modelRunsOn(model.id, target.id) && (!accounts || accounts.includes(model.id.split("/")[0])))
    const model = available.find(model => current && model.name === current.name && model.providerKind === current.providerKind && model.agentId === current.agentId)
      ?? available.find(model => model.id === preferred) ?? available[0]
    if (!model) return report(`No signed-in agent is available on ${target.name}. Add one in Settings → Agents.`)

    setNotice(undefined)
    setPreparing(previous => ({ ...previous, [chat.id]: target.name }))
    try {
      const result = await access.start(chat.id, target.id, model.id)
      if (result.missingEnvironment.length) setNotice({ id: "chat-switch", tone: "info",
        text: `Missing environment values on ${target.name} — ${result.missingEnvironment.join(", ")}. Add them in Project settings → Agents.` })
    } catch (error) {
      report(`Couldn’t switch “${chat.title}” to ${target.name}. ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setPreparing(previous => {
        const { [chat.id]: _done, ...rest } = previous
        return rest
      })
    }
  }

  return { moveChat, switchingTo }
}
