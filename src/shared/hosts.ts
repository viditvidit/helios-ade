export type HostInput = { sshPort?: number; id: string; name: string; target: string; node: string; codex: string; executorPort: number; tokenFile?: string }
export type Host = HostInput & { accountSource?: "local" | "device"; passwordSaved?: boolean; status: "unchecked" | "connected" | "unavailable"; error?: string; codexVersion?: string; requiredCodexVersion?: string; updateRequired?: boolean; executorRestartRequired?: boolean }
export type WorkspaceLocation = { projectId: string; localDirectory: string; hostId: string; directory: string }
export type HostCatalog = { pending?: {id:string;directory:string}[]; hosts: Host[]; locations: WorkspaceLocation[] }
export type WorkspaceComputer = { id: string; name: string; directory: string; projects?: Record<string, { directory: string; kind: "device" | "executor" }>; kind: "local" | "device" | "executor"; available: boolean }
export type WorkspaceAccess = { id?: string; remote(directory: string): boolean; invoke<T>(command: string, args: Record<string, unknown>): Promise<T>; preview(url: string, directory: string): Promise<string>; label(directory: string): string }
