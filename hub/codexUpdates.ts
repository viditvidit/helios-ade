import { execFile } from "node:child_process"
import { readFileSync } from "node:fs"
import { promisify } from "node:util"
import type { LocalCodex } from "../src/shared/devices.ts"
import { codexAtLeast, codexEnvironment } from "./codex.ts"
import { codexBinary } from "./detection.ts"

async function latestCodex() {
  const response = await fetch("https://registry.npmjs.org/@openai%2fcodex/latest", { signal: AbortSignal.timeout(10_000) })
  if (!response.ok) throw new Error("Codex registry unavailable")
  const { version } = await response.json() as { version?: string }
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error("Invalid Codex release")
  return version
}

/** One registry check for the whole Updates page. Normal account discovery stays offline. */
export class CodexUpdates {
  private latest?: string
  private installing = false
  local?: LocalCodex
  error?: string

  available(version?: string) {
    return this.latest && (!version || !codexAtLeast(version, this.latest)) ? this.latest : undefined
  }

  async check() {
    const [release, installed] = await Promise.allSettled([latestCodex(), codexBinary()])
    this.latest = release.status === "fulfilled" ? release.value : undefined
    this.error = this.latest ? undefined : "Couldn’t check the latest Codex release on npm."
    const codexVersion = installed.status === "fulfilled" ? installed.value.version : undefined
    this.local = {
      binary: installed.status === "fulfilled" ? installed.value.binary : process.env.HELIOS_CODEX_BIN,
      codexVersion, codexUpdate: this.available(codexVersion), overridden: Boolean(process.env.HELIOS_CODEX_BIN),
      error: installed.status === "rejected" ? "Codex unavailable" : undefined,
    }
  }

  async installLocal(version: string) {
    if (process.env.HELIOS_CODEX_BIN) throw new Error("Update the executable selected by HELIOS_CODEX_BIN.")
    if (!version || version !== this.local?.codexUpdate) throw new Error("Check for Codex updates again.")
    if (this.installing) throw new Error("Codex is already updating.")
    this.installing = true
    try {
      const script = readFileSync(new URL("./remoteUpdate.mjs", import.meta.url), "utf8")
      const input = Buffer.from(JSON.stringify({ version, local: true })).toString("base64")
      const env = codexEnvironment()
      await promisify(execFile)(process.execPath, ["--input-type=module", "-e", script, input], { timeout: 180_000, env })
        .catch(() => { throw new Error("Codex installation failed. Check npm, registry access and write permission to ~/.helios/tools.") })
      const installed = await codexBinary()
      if (!codexAtLeast(installed.version, version)) throw new Error("Helios couldn’t verify the new CLI. Check the Node installation and try again.")
      this.local = { binary: installed.binary, codexVersion: installed.version, codexUpdate: this.available(installed.version) }
      return this.local
    } finally { this.installing = false }
  }
}
