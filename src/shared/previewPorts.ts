export type PreviewRoute = { computerId: string; directory: string; url: string }

export function previewLoopback(url: URL) {
  const host = url.hostname.toLowerCase().replace(/\.$/, "")
  return host === "localhost" || host.endsWith(".localhost") || /^127(?:\.\d{1,3}){3}$/.test(host) ||
    host === "0.0.0.0" || host === "[::1]" || host === "[::]" || host === "[::ffff:0:0]" || /^\[::ffff:7f[0-9a-f]{2}:/.test(host)
}
export function previewPortNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 65535
}
