import { createHash } from "node:crypto"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { readFile, realpath } from "node:fs/promises"
import { join, resolve } from "node:path"
import type { EnvironmentValue } from "../src/shared/hosts.ts"
import { git } from "./gitWorktree.ts"
import { SshPasswords } from "./sshPasswords.ts"
import type { Store } from "./store.ts"

// These choose the agent's account or Helios's own connection, so a project value must not replace them.
const reserved = /^(HELIOS_.*|PATH|HOME|CODEX_HOME|CODEX_API_KEY|CODEX_ACCESS_TOKEN|OPENAI_API_KEY|ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|CLAUDE_CONFIG_DIR|CURSOR_API_KEY|CURSOR_AUTH_TOKEN|GEMINI_HOME|GEMINI_API_KEY|GOOGLE_API_KEY|GOOGLE_APPLICATION_CREDENTIALS)$/i
/** macOS `security` reads one 4 KB command line, and the value is hex encoded in it. */
const maxBytes = 1800

/** Environment values for one repository on this computer, shared by its worktrees. Values never leave this computer. */
export class ProjectEnvironment {
  private store: Store
  private directory: string
  private vault: SshPasswords
  constructor(store: Store, directory: string) {
    this.store = store; this.directory = join(directory, "environment")
    this.vault = new SshPasswords(store.hubId, "environment")
    store.db.exec("CREATE TABLE IF NOT EXISTS project_environment(project TEXT NOT NULL,name TEXT NOT NULL,storage TEXT NOT NULL,PRIMARY KEY(project,name))")
  }
  private async project(directory: unknown) {
    if (typeof directory !== "string" || !directory.startsWith("/")) throw new Error("Choose a project folder.")
    const root = await realpath(directory)
    const shared = await git(root, ["rev-parse", "--git-common-dir"]).then(path => realpath(resolve(root, path.trimEnd())), () => root)
    return createHash("sha256").update(shared).digest("hex").slice(0, 32)
  }
  private file(project: string, name: string) { return join(this.directory, `${project}-${name}`) }
  private rows(project: string) { return this.store.db.prepare("SELECT name,storage FROM project_environment WHERE project=? ORDER BY name").all(project) as EnvironmentValue[] }

  async change(input: { directory: unknown; name?: unknown; value?: unknown }): Promise<EnvironmentValue[]> {
    const project = await this.project(input.directory)
    const { name, value } = input
    if (name === undefined) return this.rows(project)
    if (typeof name !== "string" || !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name)) throw new Error("Use letters, numbers and underscores in the name.")
    if (value === null) {
      const row = this.rows(project).find(row => row.name === name)
      if (row?.storage === "file") rmSync(this.file(project, name), { force: true })
      else if (row) this.vault.remove(`${project}:${name}`)
      this.store.db.prepare("DELETE FROM project_environment WHERE project=? AND name=?").run(project, name)
      return this.rows(project)
    }
    if (reserved.test(name)) throw new Error(`${name} controls Helios or an agent’s account and cannot be set here.`)
    if (typeof value !== "string" || !value || /[\r\n\0]/.test(value) || Buffer.byteLength(value) > maxBytes) throw new Error(`Enter a single-line value of up to ${maxBytes} bytes.`)
    const storage = this.save(project, name, value)
    this.store.db.prepare("INSERT INTO project_environment VALUES (?,?,?) ON CONFLICT(project,name) DO UPDATE SET storage=excluded.storage").run(project, name, storage)
    return this.rows(project)
  }
  private save(project: string, name: string, value: string): EnvironmentValue["storage"] {
    try {
      this.vault.save(`${project}:${name}`, value)
      rmSync(this.file(project, name), { force: true })
      return "vault"
    } catch (error) {
      // Servers often have no desktop credential service. macOS always has one, so its errors are real.
      if (process.platform !== "linux") throw error
      mkdirSync(this.directory, { recursive: true, mode: 0o700 })
      writeFileSync(this.file(project, name), value, { mode: 0o600 })
      return "file"
    }
  }
  /** The values for a new process in this folder. A value that cannot be read stops the launch instead of going missing. */
  async values(directory: string): Promise<Record<string, string>> {
    if (!this.store.db.prepare("SELECT 1 FROM project_environment LIMIT 1").get()) return {}
    const project = await this.project(directory)
    const entries = await Promise.all(this.rows(project).map(async ({ name, storage }) => {
      const value = storage === "file" ? await readFile(this.file(project, name), "utf8").catch(error => {
        if (error.code !== "ENOENT") throw error
      }) : await this.vault.readAsync(`${project}:${name}`)
      if (value === undefined) throw new Error(`The saved value for ${name} is missing. Set it again in project settings.`)
      return [name, value] as const
    }))
    return Object.fromEntries(entries)
  }
}
