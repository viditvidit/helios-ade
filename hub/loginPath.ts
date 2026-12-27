import { execFile } from "node:child_process"
import { delimiter } from "node:path"
import { promisify } from "node:util"

let loginPath: Promise<string[]> | undefined

/** Reads the login shell's PATH once per hub. Desktop launches may not inherit paths installed by shell startup files. */
export function loginShellPath() {
  return loginPath ??= (async () => {
    try {
      const shell = process.env.SHELL || "/bin/sh"
      const { stdout } = await promisify(execFile)(shell, ["-lc", 'printf "\\nHELIOS_PATH=%s\\n" "$PATH"'], { timeout: 3000, killSignal: "SIGKILL", maxBuffer: 65536 })
      return stdout.split("\n").find(line => line.startsWith("HELIOS_PATH="))?.slice(12).split(delimiter) ?? []
    } catch { return [] /* Known install locations still work when shell startup fails. */ }
  })()
}

// Start the probe as soon as this module loads (including via --import) so it overlaps module loading and store startup.
if (process.env.HELIOS_DESKTOP_MANAGED === "1") void loginShellPath()
