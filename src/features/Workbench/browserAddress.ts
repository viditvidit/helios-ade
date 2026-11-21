import type { Preferences } from "@/shared/PreferencesProvider"

export function resolveBrowserAddress(input: string, search: Preferences["browserSearch"]) {
  const value = input.trim()
  if (!value) throw new Error("Enter an address or search.")
  const authority = value.split(/[/?#]/, 1)[0]
  const local = /^(?:(?:[^.]+\.)*localhost|127(?:\.\d{1,3}){3}|0\.0\.0\.0|\[::1\])(?::\d+)?$/i.test(authority)
  const scheme = /^([a-z][a-z\d+.-]*):/i.exec(value)
  const host = !/\s/.test(value) && (/^\[[a-f\d:.]+\](?::\d+)?$/i.test(authority) || /:\d+$/.test(authority) || authority.includes("."))
  const explicit = scheme && !local && (!host || value.includes("://"))
  if (explicit && !/^https?:\/\//i.test(value)) throw new Error("Use an HTTP or HTTPS address.")
  if (!explicit && !local && !host && !value.startsWith("//")) {
    if (search === "off") throw new Error("Enter an HTTP or HTTPS address.")
    const base = search === "duckduckgo" ? "https://duckduckgo.com/?q=" : "https://www.google.com/search?q="
    return base + encodeURIComponent(value)
  }
  const url = new URL(explicit ? value : value.startsWith("//") ? `https:${value}` : `${local ? "http" : "https"}://${value}`)
  if (url.username || url.password) throw new Error("Remove credentials from the address.")
  return url.href
}
