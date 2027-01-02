import { invoke, isTauri } from "@tauri-apps/api/core"
import { useSyncExternalStore } from "react"
import type { EditorLocation, WorkspaceAccess } from "@/shared/hosts"

/** Must match the editor IDs in `src-tauri/src/project/editor.rs`. */
export const editors = [
  { id: "cursor", label: "Cursor", remote: "cursor" },
  { id: "vscode", label: "VS Code", remote: "vscode" },
  { id: "zed", label: "Zed", remote: "zed" },
  { id: "antigravity", label: "Antigravity" },
  { id: "idea", label: "IntelliJ IDEA", jetbrains: "IU" },
  { id: "pycharm", label: "PyCharm", jetbrains: "PY" },
  { id: "webstorm", label: "WebStorm", jetbrains: "WS" },
  { id: "finder", label: "Finder" },
] as const satisfies readonly { id: string; label: string; remote?: string; jetbrains?: string }[]

export type EditorId = typeof editors[number]["id"]
export type Editor = typeof editors[number]

export const canOpenRemotely = (editor: Editor) => "remote" in editor || "jetbrains" in editor

let installed: Promise<EditorId[]> | undefined
/** Editors installed on this desktop. Probed once per launch because the probe searches the disk. */
export function installedEditors() {
  if (!isTauri()) return Promise.resolve([])
  installed ??= invoke<EditorId[]>("editor_apps").catch((error: unknown) => {
    console.error("Could not list installed editors", error)
    installed = undefined
    return []
  })
  return installed
}

const preferenceKey = "helios:editor"
const listeners = new Set<() => void>()
const readPreference = () => localStorage.getItem(preferenceKey) as EditorId | null
/** Every mounted editor control follows the default chosen on this desktop. */
export const usePreferredEditor = () => useSyncExternalStore(subscribe, readPreference)
const lastEditorKey = "helios:last-editor"
const readLastEditor = () => localStorage.getItem(lastEditorKey) as EditorId | null
export const useLastEditor = () => useSyncExternalStore(subscribe, readLastEditor)
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export function rememberEditor(id: EditorId) {
  try { localStorage.setItem(preferenceKey, id) } catch { /* Storage is optional. */ }
  listeners.forEach(listener => listener())
}
export function rememberLastEditor(id: EditorId) {
  try { localStorage.setItem(lastEditorKey, id) } catch { /* Storage is optional. */ }
  listeners.forEach(listener => listener())
}

/** Splits `user@host` or an SSH config alias the way the editors' SSH remotes read it. */
function sshDestination(target: string) {
  const at = target.lastIndexOf("@")
  return at === -1 ? { host: target } : { host: target.slice(at + 1), username: target.slice(0, at) }
}

/** The editor's SSH remote link for a device file. */
export function remoteEditorUrl(editor: Editor, location: EditorLocation, path: string) {
  const { host, username } = sshDestination(location.target)
  const folder = location.directory.replace(/(.)\/+$/, "$1")
  const absolute = path ? `${folder}/${path}` : folder
  if ("jetbrains" in editor) {
    const params = new URLSearchParams({ h: host, launchIde: "true", ideHint: editor.jetbrains, projectHint: folder })
    if (username) params.set("u", username)
    return `jetbrains://gateway/ssh/environment?${params}`
  }
  if (!("remote" in editor)) return
  const encodedPath = absolute.split("/").map(encodeURIComponent).join("/")
  if (editor.id === "zed") {
    // Zed reads this segment as SSH userinfo, so the `@` stays literal.
    const destination = username ? `${encodeURIComponent(username)}@${encodeURIComponent(host)}` : encodeURIComponent(host)
    return `zed://ssh/${destination}${encodedPath}`
  }
  const plain = location.target
  // Remote-SSH splits its authority on "+", so such a destination uses the hex-encoded JSON form.
  const destination = plain.includes("+")
    ? [...new TextEncoder().encode(JSON.stringify({ hostName: host, user: username }))].map(byte => byte.toString(16).padStart(2, "0")).join("")
    : plain
  // A trailing position opens a file; without windowId=_blank a folder link replaces the last active window.
  return `${editor.remote}://vscode-remote/ssh-remote+${encodeURIComponent(destination)}${encodedPath}${path ? ":1:1" : "?windowId=_blank"}`
}

/** Opens `path` (relative to `directory`, or the folder itself when empty) on the checkout's own computer. */
export async function openInEditor(access: WorkspaceAccess, editor: Editor, directory: string, path: string) {
  if (!access.remote(directory)) {
    await access.invoke("open_in_editor", { editor: editor.id, directory, path })
    return
  }
  if (!canOpenRemotely(editor)) throw new Error(`${editor.label} can’t open files on another computer.`)
  if (!access.editorLocation) throw new Error("This computer is unavailable.")
  const location = await access.editorLocation(directory)
  // The links carry no port. A bare SSH config alias can set its own Port; an address cannot.
  if (location.sshPort && location.sshPort !== 22 && /[@.:]/.test(location.target))
    throw new Error(`Add a Host entry for ${location.target} with Port ${location.sshPort} to ~/.ssh/config, then set the device’s SSH address to that alias.`)
  await invoke("open_editor_url", { url: remoteEditorUrl(editor, location, path) })
}
