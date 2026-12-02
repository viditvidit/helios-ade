import type { GitChange } from "./projectGit"

const isStaged = (entry: GitChange) => entry.index !== " " && entry.index !== "?"
const area = (path: string) => path.split("/").slice(0, -1).slice(0, 2).join("/") || "project files"
const lines = (entry: GitChange) => {
  const counts = [entry.staged_counts, entry.unstaged_counts]
  const added = counts.reduce((sum, item) => sum + (item?.additions ?? 0), 0), removed = counts.reduce((sum, item) => sum + (item?.deletions ?? 0), 0)
  return `- ${entry.path}${added || removed ? ` (+${added} -${removed})` : ""}`
}

/** Describes a commit from its files: a verb and the files or folders it touches, then each file with its line counts. */
export function commitMessage(entries: GitChange[], stagedOnly: boolean) {
  const files = stagedOnly ? entries.filter(isStaged) : entries
  if (!files.length) return "Update project"
  const verb = files.every(entry => entry.deleted) ? "Remove" : files.every(entry => entry.index === "A" || entry.index === "?") ? "Add" : "Update"
  const names = files.length <= 3 ? files.map(entry => entry.path.split("/").at(-1)!) : [...new Set(files.map(entry => area(entry.path)))]
  const listed = names.slice(0, 3).join(", ").replace(/, ([^,]*)$/, " and $1")
  const more = names.length > 3 ? ` and ${names.length - 3} more ${files.length <= 3 ? "files" : "areas"}` : ""
  const subject = `${verb} ${listed}${more}`.slice(0, 72)
  const shown = files.slice(0, 15).map(lines)
  return `${subject}\n\n${[...shown, ...(files.length > 15 ? [`…and ${files.length - 15} more files`] : [])].join("\n")}`
}
