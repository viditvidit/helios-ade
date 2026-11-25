export type HtmlOutput = {
  id: string
  hash: string
  title: string
  fallbackText: string
}

export const maxHtmlBytes = 512 * 1024
export const maxHtmlOutputs = 4
export const maxHtmlTitle = 120
export const maxHtmlFallback = 2000

function boundedText(value: unknown, limit: number): value is string {
  return typeof value === "string" && value.length <= limit && Boolean(value.trim())
}

export function validHtmlOutputs(value: unknown): value is HtmlOutput[] {
  const digest = (text: unknown) => typeof text === "string" && /^[0-9a-f]{64}$/.test(text)
  return Array.isArray(value) && value.length <= maxHtmlOutputs && value.every((entry: unknown) => {
    if (!entry || typeof entry !== "object" || Object.keys(entry).length !== 4) return false
    const output = entry as Partial<HtmlOutput>
    return digest(output.id) && digest(output.hash) && boundedText(output.title, maxHtmlTitle) && boundedText(output.fallbackText, maxHtmlFallback)
  })
}
