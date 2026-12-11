import type { FileRoot } from "../Sessions/workspaceState"
import type { WorkspaceAccess } from "../../shared/hosts"
import { projectScripts, type ProjectScript } from "./projectScripts.ts"

export type ScriptFolder = { root: FileRoot; access: WorkspaceAccess }
export type ScriptDiscovery = { root: FileRoot; scripts: ProjectScript[]; error?: string }

const cache = new Map<string, Promise<ScriptDiscovery>>()
const folderKey = (root: FileRoot) => root.computerId + "\0" + root.directory

export function readScriptFolder({ root, access }: ScriptFolder) {
  const key = folderKey(root)
  let read = cache.get(key)
  if (!read) {
    read = projectScripts(access, root.directory).then(
      scripts => ({ root, scripts }),
      error => ({ root, scripts: [], error: String(error).replace(/^Error:\s*/, "") }),
    )
    cache.set(key, read)
  }
  return read
}

export function refreshScriptFolders(folders: readonly ScriptFolder[]) {
  for (const { root } of folders) cache.delete(folderKey(root))
}
