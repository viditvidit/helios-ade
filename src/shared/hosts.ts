export type HostInput = { sshPort?: number; id: string; name: string; target: string; node: string; codex: string }
// A LAN computer keeps its address in `target`, its runtime port in `port`, and the certificate it was paired with. Absent transport means SSH.
export type Host = HostInput & { passwordSaved?: boolean; deviceCodex?: string; status: "unchecked" | "connected" | "unavailable"; error?: string; transport?: "ssh" | "lan"; port?: number; fingerprint?: string; certificate?: string }
export type HostCatalog = { pending?: { id: string; directory: string; hostId?: string }[]; hosts: Host[] }
export type WorkspaceComputer = { id: string; name: string; directory: string; platform?: string; projectFolder?: string; projectDirectory?: string; projectId?: string; folders?: string[]; kind: "local" | "device"; available: boolean }
export type EditorLocation = { target: string; sshPort?: number; directory: string }
export type WorkspaceAccess = { id?: string; remote(directory: string): boolean; editorLocation?(directory: string): Promise<EditorLocation>; invoke<T>(command: string, args: Record<string, unknown>): Promise<T>; preview(url: string, directory: string): Promise<string>; label(directory: string): string }
export type PreviewShare = { id: string; projectId: string; hostId: string; source: "local" | "device"; port: number; receiverPort: number; state: "waiting" | "ready" | "failed"; error?: string }

export type DeviceGithubAuth =
  | { state: "missing" | "signedOut" }
  | { state: "signedIn"; login: string }
  | { state: "pending"; code?: string }
  | { state: "error"; message: string }
