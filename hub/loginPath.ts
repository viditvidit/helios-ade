import { execFile } from "node:child_process"
import { delimiter } from "node:path"
import { promisify } from "node:util"

let loginPath: Promise<string[]> | undefined

const launchd = process.env.HELIOS_HUB_SUPERVISOR === "launchd"

async function shellPath(flags: string, timeout: number) {
  const shell = process.env.SHELL || "/bin/sh"
  const { stdout } = await promisify(execFile)(shell, [flags, 'printf "\\nHELIOS_PATH=%s\\n" "$PATH"'], { timeout, killSignal: "SIGKILL", maxBuffer: 65536 })
  return stdout.split("\n").find(line => line.startsWith("HELIOS_PATH="))?.slice(12).split(delimiter) ?? []
}

/** Reads the login shell's PATH once per hub. Desktop launches may not inherit paths installed by shell startup files. */
export function loginShellPath() {
  return loginPath ??= (async () => {
    // Many installers edit only the interactive rc file. Reading it can take seconds, so only the background hub,
    // which rarely restarts, waits for it.
    if (launchd) try { return await shellPath("-ilc", 8000) } catch { /* Fall back to the login files. */ }
    try { return await shellPath("-lc", 3000) }
    catch { return [] /* Known install locations still work when shell startup fails. */ }
  })()
}

// Start the probe as soon as this module loads (including via --import) so it overlaps module loading and store startup.
if (launchd || process.env.HELIOS_DESKTOP_MANAGED === "1") void loginShellPath()
