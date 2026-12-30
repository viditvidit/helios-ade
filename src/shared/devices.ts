import type { AccountView, Catalog, RunRequest, HubRuntimeView } from './runtime.js'
import type { ScratchpadImage } from './scratchpads.js'
import type { DeviceHealthSnapshot, DeviceResources } from './deviceWarnings.js'

export type DeviceKind = 'laptop' | 'computer' | 'server'
export const DEVICE_PROTOCOL = 1
export type OpenDeviceTerminal = { sessionId?: string; owner?: number; directory: string }
export type Device = { kind?: DeviceKind; hostId: string; deviceId: string; status: 'connected' | 'unavailable'; error?: string; detection?: Catalog['detection']; accounts: AccountView[]; catalogVersion?: number; runtimeUpdate?: 'available' | 'current' | 'newer'; deviceQueue?: boolean; autoStart?: boolean; canStopForUpdate?: boolean; updateBlockers?: string[]; openTerminals?: OpenDeviceTerminal[]; health?: DeviceHealthSnapshot }
export type DeviceHealth = { release?: string; codex?: string; catalogVersion?: number; active: boolean; deviceQueue?: boolean; autoStart?: boolean; canStopForUpdate?: boolean; blockers?: string[]; openTerminals?: OpenDeviceTerminal[]; resources?: DeviceResources }
export const isTerminalUpdateBlocker = (message: string) => /^Close \d+ open Helios terminals? on this device\.$/.test(message)
export type DeviceWorkspace = { projectId: string; hostId: string; directory: string }
export type LocalCodex = { binary?: string; codexVersion?: string; codexUpdate?: string; overridden?: boolean; error?: string }
export type DeviceCatalog = { localCodex?: LocalCodex; codexCheckError?: string; expectedCatalogVersion?: number; checks?: { hostId: string; state: 'checking' | 'failed'; error?: string }[]; devices: Device[]; workspaces: DeviceWorkspace[] }
export type DeviceRun = { workspaceRoots?: string[]; parentRunId?: string; parentThreadId?: string; continuationOf?: string; coordinatorId: string; sharedProjectId?: string; projectHostId?: string; request: RunRequest; attachmentData?: string[]; scratchpadAttachments?: ScratchpadImage[]; scratchpadAttachmentData?: string[]; participantName: string; context: string; nativeId?: string; sourceHome?: string; sideChat?: true }
export type DevicePoll = { runtime: HubRuntimeView; requests: { id: string; runId: string; remainingMs: number; path: 'read' | 'team'; input: unknown }[] }
export type DeviceConnection = Device & { port: number; token: string; catalog?: Catalog }
// Account IDs carry the runtime owner; selecting a model can never silently select another device.
export const deviceAccount = (hostId: string, accountId: string) => `device:${hostId}:${accountId}`
export function modelRunsOn(modelId: string, computerId: string) {
  return (accountDevice(modelId.split("/")[0])?.hostId ?? "local") === computerId
}

export function accountDevice(id: string) {
  const match = /^device:([\w-]+):([\w-]+)$/.exec(id)
  return match ? { hostId: match[1], accountId: match[2] } : undefined
}
