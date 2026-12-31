import type { PhoneFile, PhoneFolder, PhoneScratchpad } from "../src/shared/phone.ts"
import { scratchpadAgentDocument } from "../src/shared/scratchpads.ts"
import { phoneCheckout } from "./phoneChanges.ts"
import { runWorkspace, type MentionDeps } from "./phoneMentions.ts"

export async function phoneWorkbench(deps: MentionDeps, chatId: string, kind: string, path: string, padId?: string) {
  const { projectId, computerId, directory, tree, run } = phoneCheckout(deps.store, deps.runtime, chatId)
  if (kind === "scratchpads") {
    if (!deps.scratchpads) throw new Error("Scratchpads unavailable.")
    if (!padId) return deps.scratchpads.mentionable(projectId).map(({ id, title, updatedAt }): PhoneScratchpad => ({ id, name: title, updatedAt }))
    const pad = deps.scratchpads.get(projectId, padId)
    if (!pad) throw new Error("Scratchpad unavailable in this project.")
    return { name: pad.title, content: scratchpadAgentDocument(pad) }
  }

  if (!directory || (computerId !== "local" && deps.devices?.connection(computerId).status !== "connected")) {
    throw new Error("This computer is unavailable.")
  }
  if (path.length > 4096 || /[\x00-\x1f\\]/.test(path) || (path && path.split("/").some(part => !part || part === "." || part === ".."))) {
    throw new Error("Choose a path inside this checkout.")
  }
  // Imported histories may refer to a folder outside the registered project.
  if (!tree && !run) deps.store.projectFolder(projectId, computerId, directory)
  const root = { hostId: computerId, directory }
  if (kind === "file") {
    const { text, truncated } = await runWorkspace<{ text: string | null; truncated: boolean }>(deps, root, { command: "project_file", path, phone: true })
    if (text === null) throw new Error("Only text files can be opened on your phone.")
    return { path, content: text, truncated } satisfies PhoneFile
  }
  const listing = await runWorkspace<{ entries: { name: string; directory: boolean }[]; truncated: boolean }>(deps, root, {
    command: "project_files", path, phone: true,
  })
  const entries = listing.entries.sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name))
  return {
    entries: entries.map(({ name, directory }) => ({ name, path: path ? `${path}/${name}` : name, kind: directory ? "folder" : "file" })),
    truncated: listing.truncated,
  } satisfies PhoneFolder
}
