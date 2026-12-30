import type { WorkspaceAccess } from "@/shared/hosts"

type Base64Uint8Array = Uint8ArrayConstructor & { fromBase64?: (input: string) => Uint8Array<ArrayBuffer> }

export function decodeBase64(input: string): Uint8Array<ArrayBuffer> {
  const fromBase64 = (Uint8Array as Base64Uint8Array).fromBase64
  if (fromBase64) return fromBase64(input)
  const raw = atob(input)
  const out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

// SSH returns base64. Tauri returns ArrayBuffer, or a number[] on WebKit's IPC fallback.
export async function readWorkspaceBytes(invoke: WorkspaceAccess["invoke"], command: string, directory: string, path: string): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = await invoke<ArrayBuffer | number[] | string>(command, { directory, path })
  return typeof bytes === "string" ? decodeBase64(bytes)
    : bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : Uint8Array.from(bytes)
}
