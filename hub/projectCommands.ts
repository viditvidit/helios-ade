import { readFileSync, readdirSync, realpathSync, statSync } from "node:fs"
import { join } from "node:path"

/** A project command: `.helios/commands/<name>.md` in a checkout, offered under `/` to every agent. */
export type ProjectCommand = { name: string; description: string; body: string }

const fileLimit = 64 * 1024
const maxCommands = 50

/** Reads a checkout's project commands. A missing folder means none; the files are prompt text and are never run. */
export function projectCommands(checkout: string): ProjectCommand[] {
  let folder: string, files: string[]
  // An unreadable folder, or a file where the folder should be, means no commands rather than a failed turn.
  try {
    folder = realpathSync(join(checkout, ".helios", "commands"))
    if (!folder.startsWith(realpathSync(checkout) + "/")) return []
    files = readdirSync(folder)
  } catch { return [] }
  return files.filter(file => /^[\w-]{1,80}\.md$/.test(file)).sort().slice(0, maxCommands).flatMap(file => {
    const path = join(folder, file)
    try {
      const stat = statSync(path)
      if (!stat.isFile() || stat.size > fileLimit) return []
      const { description, body } = parse(readFileSync(path, "utf8"))
      return body.trim() ? [{ name: file.slice(0, -3), description: description || "Project command", body }] : []
    } catch { return [] }
  })
}

/** An optional `---` front matter block may set `description:`; the rest is the prompt. */
function parse(text: string) {
  const front = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text)
  const description = front ? /^description:\s*(.+)$/m.exec(front[1])?.[1].trim().replace(/^["']|["']$/g, "") ?? "" : ""
  return { description: description.slice(0, 200), body: front ? text.slice(front[0].length) : text }
}

/** Instructions for a turn that starts with a project command: its prompt, with `$ARGUMENTS` set to the rest of the message. */
export function projectCommandContext(commands: readonly ProjectCommand[], prompt: string) {
  // The `/` menu inserts `$name`; a typed `/name` works too.
  const match = /^\s*(?:\/\$?|\$)([\w-]{1,80})(?=\s|$)([\s\S]*)$/.exec(prompt)
  const command = match && commands.find(entry => entry.name === match[1])
  if (!command) return ""
  const args = match[2].trim()
  const body = command.body.includes("$ARGUMENTS") ? command.body.replaceAll("$ARGUMENTS", args) : command.body
  return `The user ran the project command /${command.name} from .helios/commands/${command.name}.md. Follow its instructions (quoted project file) for this request${args && !command.body.includes("$ARGUMENTS") ? `, applied to the rest of the user's message` : ""}.\nInstructions (quoted): ${JSON.stringify(body.trim())}`
}
