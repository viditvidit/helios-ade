import { execFile } from "node:child_process"
import { readFileSync } from "node:fs"
import { delimiter, join } from "node:path"
import { promisify } from "node:util"
import { writePrivateJson } from "./hubConnection.ts"

let loginPath: Promise<string[]> | undefined
let refreshed: Promise<string[] | undefined> | undefined

const launchd = process.env.HELIOS_HUB_SUPERVISOR === "launchd"
const directoryFlag = process.argv.indexOf("--data-dir")
const directory = directoryFlag >= 0 ? process.argv[directoryFlag + 1] : undefined
const saved = launchd && directory ? join(directory, "login-path.json") : undefined

async function shellPath(flags: string, timeout: number) {
  const shell = process.env.SHELL || "/bin/sh"
  const { stdout } = await promisify(execFile)(shell, [flags, 'printf "\\nHELIOS_PATH=%s\\n" "$PATH"'], { timeout, killSignal: "SIGKILL", maxBuffer: 65536 })
  return stdout.split("\n").find(line => line.startsWith("HELIOS_PATH="))?.slice(12).split(delimiter) ?? []
}

/** The PATH the background hub last read from the user's interactive shell. */
export function savedLoginPath(path = saved): string[] | undefined {
  try {
    const paths = JSON.parse(readFileSync(path!, "utf8"))
    return Array.isArray(paths) && paths.length && paths.every(item => typeof item === "string") ? paths : undefined
  } catch { return undefined }
}

async function interactivePath() {
  const paths = await shellPath("-ilc", 8000)
  if (!paths.length) throw new Error("The shell did not report its PATH")
  if (saved) try { writePrivateJson(saved, paths) } catch { /* The next start reads the shell again. */ }
  return paths
}

/** Reads the login shell's PATH once per hub. Desktop launches may not inherit paths installed by shell startup files. */
export function loginShellPath() {
  return loginPath ??= (async () => {
    // Many installers edit only the interactive rc file. Reading it can take seconds, so the background hub starts
    // with the PATH it saved last time and reads the shell again alongside.
    if (launchd) {
      const previous = savedLoginPath()
      const current = interactivePath()
      if (previous) {
        refreshed = current.then(paths => { loginPath = Promise.resolve(paths); return paths }, () => undefined)
        return previous
      }
      try { return await current } catch { /* Fall back to the login files. */ }
    }
    try { return await shellPath("-lc", 3000) }
    catch { return [] /* Known install locations still work when shell startup fails. */ }
  })()
}

/** Settles once a PATH saved by an earlier hub has been read again, with the new one if that worked. */
export async function refreshedLoginPath() {
  await loginShellPath()
  return refreshed
}

// Start the probe as soon as this module loads (including via --import) so it overlaps module loading and store startup.
if (launchd || process.env.HELIOS_DESKTOP_MANAGED === "1") void loginShellPath()
