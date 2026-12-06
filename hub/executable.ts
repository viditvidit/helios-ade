// Process helpers that differ on Windows: CLIs installed by npm are `.cmd` shims, which Node cannot spawn directly,
// and Windows has no process groups, so a child is checked by its pid.
type Platform = NodeJS.Platform

/** Candidate file names for a command: PATHEXT extensions on Windows, the bare name elsewhere. */
export function executableNames(name: string, platform: Platform = process.platform) {
  if (platform !== "win32") return [name]
  const extensions = (process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean)
  return [...extensions.map(extension => name + extension.toLowerCase()), name]
}

/**
 * The spawn target for a binary. A `.cmd` or `.bat` shim runs through cmd.exe, and an argument that cmd would
 * interpret is refused rather than escaped, so an agent's arguments cannot add commands.
 */
export function spawnCommand(binary: string, args: string[], platform: Platform = process.platform): { file: string; args: string[]; windowsVerbatimArguments?: true } {
  if (platform !== "win32" || !/\.(cmd|bat)$/i.test(binary)) return { file: binary, args }
  if (/["&|<>^%!\r\n\0]/.test(binary) || args.some(arg => /["&|<>^%!\r\n\0]/.test(arg))) throw new Error("This agent command has characters Windows cmd cannot pass safely")
  const command = [binary, ...args].map(part => `"${part}"`).join(" ")
  return { file: process.env.ComSpec ?? "cmd.exe", args: ["/d", "/s", "/c", `"${command}"`], windowsVerbatimArguments: true }
}

/** The target for `process.kill`: the process group on POSIX, the process itself on Windows. */
export function processTarget(pid: number, platform: Platform = process.platform) {
  return platform === "win32" ? pid : -pid
}
