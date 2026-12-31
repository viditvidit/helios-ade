// Prevents idle system sleep while the background hub has work, so quitting the desktop doesn't pause it.
// The open desktop holds its own activity for as long as it runs.
import { spawn, type ChildProcess } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"

export class KeepAwake {
  private holder?: ChildProcess
  private preference: string
  constructor(dataDir: string) { this.preference = join(dataDir, "keep-awake.json") }
  /** The desktop saves Settings → General → Keep Mac awake here. It defaults to on. */
  private allowed() {
    try { return JSON.parse(readFileSync(this.preference, "utf8")).enabled !== false } catch { return true }
  }
  update(working: boolean) {
    if (!working || !this.allowed()) { this.holder?.kill(); this.holder = undefined; return }
    if (this.holder) return
    // -i allows the display to sleep. -w ends the hold if the hub dies.
    const holder = this.holder = spawn("/usr/bin/caffeinate", ["-i", "-w", String(process.pid)], { stdio: "ignore" })
    const ended = () => { if (this.holder === holder) this.holder = undefined }
    holder.on("error", ended).on("exit", ended)
  }
}
