// Device paths follow the device's own platform. These are pure string checks, shared by the hub and the renderer,
// so the coordinator can validate a Windows checkout without running on Windows.
export type DevicePlatform = "win32" | "posix"

export function devicePlatform(value?: string): DevicePlatform {
  return value === "win32" ? "win32" : "posix"
}

export function isAbsoluteDevicePath(value: unknown, platform: DevicePlatform = "posix"): boolean {
  if (typeof value !== "string" || value.includes("\0")) return false
  return platform === "win32"
    ? /^[A-Za-z]:[\\/]/.test(value) || /^\\\\[^\\/]+[\\/][^\\/]+/.test(value)
    : value.startsWith("/")
}

/** `~/` or `~\` followed by a path under the device user's home folder. */
export function isHomeRelativeDevicePath(value: unknown): value is string {
  return typeof value === "string" && /^~[\\/]/.test(value)
}

// Windows names are case-insensitive and may be written with either separator, so compare a canonical form.
const canonicalWindows = (path: string) => path.replace(/\//g, "\\").replace(/\\+$/, "").replace(/^[a-zA-Z]:/, drive => drive.toUpperCase()).toLowerCase()

export function sameDevicePath(left: string, right: string, platform: DevicePlatform = "posix") {
  return platform === "win32" ? canonicalWindows(left) === canonicalWindows(right) : left === right
}

/** Whether `child` is inside `root`, not `root` itself. */
export function isInsideDevicePath(root: string, child: string, platform: DevicePlatform = "posix") {
  if (platform === "win32") return canonicalWindows(child).startsWith(canonicalWindows(root) + "\\")
  return child.startsWith(root.endsWith("/") ? root : root + "/")
}

/** A path that is absolute on either platform, for boundaries where the owning computer is not known. The device validates it again. */
export function looksAbsoluteDevicePath(value: unknown): boolean {
  return isAbsoluteDevicePath(value, "win32") || isAbsoluteDevicePath(value, "posix")
}

/**
 * The platform an absolute path was written for: a drive letter or UNC prefix is Windows, anything else is POSIX.
 * Used where a checkout path is at hand but its computer is not.
 */
export function inferDevicePlatform(path: string): DevicePlatform {
  return /^[A-Za-z]:[\\/]|^\\\\/.test(path) ? "win32" : "posix"
}

const separatorFor = (platform: DevicePlatform) => platform === "win32" ? /[\\/]/ : /\//

/** The path's parts; relative paths from a device use `/`, so Windows also accepts `\`. */
export function splitDevicePath(path: string, platform: DevicePlatform = "posix") {
  return path.split(separatorFor(platform))
}

export function endsWithSeparator(path: string, platform: DevicePlatform = "posix") {
  return separatorFor(platform).test(path.slice(-1))
}

/** A filesystem root: `/`, or a Windows drive root such as `C:\`. */
export function isDeviceRoot(path: string, platform: DevicePlatform = "posix") {
  return platform === "win32" ? /^[A-Za-z]:[\\/]?$/.test(path) : path === "/"
}

/** The folder above `path`, keeping the root: `C:\a` gives `C:\`. */
export function parentDevicePath(path: string) {
  const platform = inferDevicePlatform(path)
  const trimmed = path.replace(platform === "win32" ? /[\\/]+$/ : /\/+$/, "")
  const index = platform === "win32" ? Math.max(trimmed.lastIndexOf("\\"), trimmed.lastIndexOf("/")) : trimmed.lastIndexOf("/")
  if (index < 0) return path
  const parent = trimmed.slice(0, index)
  if (platform === "win32") return /^[A-Za-z]:$/.test(parent) ? parent + "\\" : parent || path
  return parent || "/"
}

/** `path` joined with `child`, using the separator the root was written with. */
export function joinDevicePath(root: string, child: string) {
  const platform = inferDevicePlatform(root)
  const separator = platform === "win32" ? "\\" : "/"
  return root.replace(platform === "win32" ? /[\\/]+$/ : /\/+$/, "") + separator + child
}

/** An absolute folder on the given platform, or in either form when the computer is not named. Membership is checked by the folder lookup. */
export function isAbsoluteFolderOn(platform: DevicePlatform | undefined, value: unknown): boolean {
  return platform ? isAbsoluteDevicePath(value, platform) : looksAbsoluteDevicePath(value)
}
