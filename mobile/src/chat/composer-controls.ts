import { composerModes, composerModeValue, resolveAcpMode, type ComposerMode } from "@helios/shared/acpMode"
import type { ChatPermission, Mode } from "@helios/shared/runner"
import { isAcpKind } from "@helios/shared/runtime"
import { useEffect, useMemo, useState } from "react"
import type { Computer, InboxChat, Model, Project, TurnSettings } from "@/hub"
import { resolveModel } from "./model-names"

const effortNames: Record<string, string> = {
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Max",
}

export function formatEffort(effort?: string, labels?: Record<string, string>): string | undefined {
  if (!effort) return undefined
  return labels?.[effort] ?? effortNames[effort.toLowerCase()] ?? (effort.charAt(0).toUpperCase() + effort.slice(1))
}

export type ChatControlsState = {
  computer?: Computer
  computers: Computer[]
  /** A delegated chat stays on the computer it started on. */
  computerLocked: boolean
  model?: Model
  models: Model[]
  modeOptions: ComposerMode[]
  modeValue?: string
  modeLabel: string
  reasoningEffort?: string
  turnSettings: TurnSettings
  selectComputer: (computerId: string) => void
  selectModel: (modelId: string) => void
  selectMode: (option: ComposerMode) => void
  selectEffort: (effort?: string) => void
}

export function useChatControls({
  project,
  chat,
  computers,
  models,
  defaultModel,
  initialComputerId,
  newChat = !chat,
}: {
  project?: Project
  chat?: InboxChat
  /** Sends every setting, not only the changed ones. A new side chat takes its defaults from its parent `chat`. */
  newChat?: boolean
  computers: Computer[]
  models: Model[]
  defaultModel?: string
  initialComputerId?: string
}): ChatControlsState {
  const [pickedComputer, setPickedComputer] = useState<string>()
  const [pickedModel, setPickedModel] = useState<string>()
  const [pickedMode, setPickedMode] = useState<{ mode: Mode; permission?: ChatPermission; agentMode?: string }>()
  const [pickedEffort, setPickedEffort] = useState<string | null>(null)

  useEffect(() => {
    setPickedComputer(undefined)
    setPickedModel(undefined)
    setPickedMode(undefined)
    setPickedEffort(null)
  }, [chat?.id])

  const projectComputers = useMemo(() => {
    if (!project?.computerIds.length) return computers
    const allowed = new Set(project.computerIds)
    const filtered = computers.filter(item => allowed.has(item.id))
    return filtered.length ? filtered : computers
  }, [computers, project])

  const defaultComputerId = chat?.computerId
    ?? (projectComputers.find(item => item.id === initialComputerId && item.available)
      ?? projectComputers.find(item => item.available)
      ?? projectComputers[0])?.id

  const computerId = pickedComputer && projectComputers.some(item => item.id === pickedComputer)
    ? pickedComputer
    : defaultComputerId
  const computer = projectComputers.find(item => item.id === computerId)

  const computerModels = useMemo(
    () => models.filter(item => item.computerId === computerId),
    [computerId, models],
  )

  const defaultModelId = useMemo(() => {
    const chatResolved = resolveModel(computerModels, chat?.modelId)
    if (chatResolved) return chatResolved.id
    const projectDefault = computerId ? project?.defaultModels?.[computerId] : undefined
    const projectResolved = resolveModel(computerModels, projectDefault)
    if (projectResolved) return projectResolved.id
    const globalResolved = resolveModel(computerModels, defaultModel)
    if (globalResolved) return globalResolved.id
    return computerModels[0]?.id
  }, [chat?.modelId, computerId, computerModels, defaultModel, project?.defaultModels])

  const modelId = pickedModel && computerModels.some(item => item.id === pickedModel) ? pickedModel : defaultModelId
  const model = computerModels.find(item => item.id === modelId)

  const providerKind = model?.providerKind ?? chat?.providerKind
  const nativeModes = model?.modes ?? []
  const modeOptions = useMemo(
    () => composerModes(providerKind, nativeModes, model?.autoReview),
    [model?.autoReview, nativeModes, providerKind],
  )

  const effectiveMode: Mode = isAcpKind(providerKind)
    ? "build"
    : pickedMode?.mode ?? chat?.mode ?? project?.defaultMode ?? "build"
  const effectivePermission: ChatPermission = pickedMode?.permission
    ?? chat?.permission
    ?? (providerKind === "acp" ? "ask" : "workspace-auto")
  const effectiveAgentMode = isAcpKind(providerKind)
    ? resolveAcpMode(providerKind, nativeModes, effectivePermission, pickedMode?.agentMode ?? chat?.agentMode)
    : undefined

  const modeValue = composerModeValue(
    providerKind,
    { mode: effectiveMode, permission: effectivePermission, agentMode: effectiveAgentMode },
    modeOptions,
    model?.autoReview,
  )
  const modeLabel = modeOptions.find(item => item.value === modeValue)?.label
    ?? (effectiveMode === "plan" ? "Plan" : "Build")

  const reasoningEffort = pickedEffort !== null
    ? (pickedEffort || undefined)
    : chat?.reasoningEffort && model?.reasoningEfforts?.includes(chat.reasoningEffort)
      ? chat.reasoningEffort
      : model?.defaultReasoningEffort

  const turnSettings = useMemo<TurnSettings>(() => {
    const out: TurnSettings = {}
    if (computerId && (newChat || computerId !== chat?.computerId)) out.computerId = computerId
    if (modelId && (newChat || modelId !== chat?.modelId)) out.modelId = modelId
    if (pickedMode || newChat) {
      out.mode = effectiveMode
      if (effectiveMode === "build") out.permission = effectivePermission
      if (effectiveAgentMode) out.agentMode = effectiveAgentMode
    }
    if ((pickedEffort !== null || (newChat && chat)) && reasoningEffort) out.reasoningEffort = reasoningEffort
    return out
  }, [chat, computerId, effectiveAgentMode, effectiveMode, effectivePermission, modelId, newChat, pickedEffort, pickedMode, reasoningEffort])

  return {
    computer,
    computers: projectComputers,
    computerLocked: Boolean(chat?.delegated),
    model,
    models: computerModels,
    modeOptions,
    modeValue,
    modeLabel,
    reasoningEffort,
    turnSettings,
    selectComputer(nextComputerId: string) {
      setPickedComputer(nextComputerId)
      if (pickedModel && !models.some(item => item.id === pickedModel && item.computerId === nextComputerId)) {
        setPickedModel(undefined)
      }
    },
    selectModel(nextModelId: string) {
      setPickedModel(nextModelId)
      setPickedEffort(null)
    },
    selectMode(option: ComposerMode) {
      setPickedMode(option.settings)
    },
    selectEffort(effort?: string) {
      setPickedEffort(effort ?? "")
    },
  }
}
