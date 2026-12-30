export type HostInput = { sshPort?: number; id: string; name: string; target: string; node: string; codex: string }
/** What the user must do before background connections work: confirm a new host key, sign in, or check a changed key. */
export type HostAttention = "hostKey" | "signIn" | "keyChanged"
export type Host = HostInput & { passwordSaved?: boolean; deviceCodex?: string; status: "unchecked" | "connected" | "unavailable"; error?: string; attention?: HostAttention }
export type SshSignInState =
  | { state: "connecting" | "connected" }
  | { state: "prompt"; id: string; kind: "hostKey" | "secret"; text: string }
  | { state: "failed"; message: string }
export type HostCatalog = { pending?: { id: string; directory: string; hostId?: string }[]; hosts: Host[] }
export type ComputerReadinessInfo = {
  error?: string
  runtimeUpdate?: import("./devices.js").Device["runtimeUpdate"]
  canRecoverRuntime: boolean
  accountIds?: string[]
}
export type WorkspaceComputer = { id: string; name: string; directory: string; projectFolder?: string; projectDirectory?: string; projectId?: string; folders?: string[]; kind: "local" | "device"; available: boolean; filesAvailable?: boolean; readiness?: ComputerReadinessInfo }
/** A saved environment value. Its content stays on the computer that uses it. */
export type EnvironmentValue = { name: string; storage: "vault" | "file" }
export type UploadFile = { path: string; file: File }
/** Moves files between this computer and a device checkout. Only device workspaces have it. */
export type FileTransfers = {
  /** Paths that already exist in the folder. */
  existing(directory: string, folder: string, files: UploadFile[]): Promise<string[]>
  upload(id: string, directory: string, folder: string, files: UploadFile[], replace: boolean): Promise<void>
  /** Saves to this computer's Downloads folder. */
  download(id: string, directory: string, path: string): Promise<{ name: string; skipped: number }>
  progress(id: string): Promise<{ done?: number; total?: number }>
  cancel(id: string): Promise<void>
}
export type EditorLocation = { target: string; sshPort?: number; directory: string }
export type WorkspaceAccess = { id?: string; fileEditing?: boolean; remote(directory: string): boolean; editorLocation?(directory: string): Promise<EditorLocation>; transfers?: FileTransfers; invoke<T>(command: string, args: Record<string, unknown>): Promise<T>; preview(url: string, directory: string): Promise<string>; label(directory: string): string }
export type PreviewShare = { id: string; projectId: string; hostId: string; source: "local" | "device"; port: number; receiverPort: number; state: "waiting" | "ready" | "failed"; error?: string; automatic?: boolean }

export const githubSshError = "Could not check GitHub over SSH. Check the device connection and try again."
export const runtimeSshError = "Could not reach the Helios runtime through SSH."

export type DeviceGithubAuth =
  | { state: "missing" | "signedOut" }
  | { state: "signedIn"; login: string }
  | { state: "pending"; code?: string }
  | { state: "error"; message: string }

const gitAuthErrorPattern = /authentication failed|could not read username|terminal prompts disabled|permission denied \((?:publickey|keyboard-interactive)|permission denied to |invalid username or (?:token|password)|returned error:\s*(?:401|403)\b|github authentication failed|support for password authentication was removed/i

export function isGitAuthError(message?: string) {
  return Boolean(message && gitAuthErrorPattern.test(message))
}
