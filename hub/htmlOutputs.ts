import { createHash } from "node:crypto"
import { maxHtmlBytes, maxHtmlFallback, maxHtmlTitle, validHtmlOutputs } from "../src/shared/htmlOutputs.ts"
import type { Devices } from "./devices.ts"
import type { StoredRun } from "./orchestrationStore.ts"
import type { Store } from "./store.ts"

export const publishHtmlPath = "/context/publish-html"
export const publishHtmlTool = {
  name: "publish_html",
  description: "Publish a self-contained HTML reply with inline scripts and styles and a plain-text fallback. Use the current Helios run ID. The page opens on user request and has no network or file access.",
  inputSchema: {
    type: "object",
    properties: { runId: { type: "string" }, title: { type: "string", maxLength: maxHtmlTitle }, html: { type: "string" }, fallbackText: { type: "string", maxLength: maxHtmlFallback } },
    required: ["runId", "title", "html", "fallbackText"],
    additionalProperties: false,
  },
}

export function htmlOutputContext(runId: string) {
  return `To provide an interactive HTML reply when useful to the user, call the Helios publish_html tool with runId ${JSON.stringify(runId)}, a title, self-contained HTML (maximum 512 KiB), and a plain-text summary.`
}

export function isHtmlOutputTool(title: string | undefined, input: unknown) {
  if (/(?:\b|__)publish_html\b/.test(title ?? "")) return true
  return !!input && typeof input === "object" && "html" in input && "fallbackText" in input && "runId" in input
}

const digest = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex")

export function prepareHtmlOutput(input: Record<string, unknown>) {
  if (typeof input.html !== "string" || !input.html.trim() || Buffer.byteLength(input.html) > maxHtmlBytes) {
    throw new Error("Provide nonempty HTML of at most 512 KiB.")
  }
  const title = typeof input.title === "string" ? input.title.trim() : ""
  const fallbackText = typeof input.fallbackText === "string" ? input.fallbackText.trim() : ""
  const bytes = Buffer.from(input.html)
  const hash = digest(bytes)
  const output = { id: digest(JSON.stringify([hash, title, fallbackText])), hash, title, fallbackText }
  if (!validHtmlOutputs([output])) throw new Error(`Provide a title of up to ${maxHtmlTitle} characters and a text summary of up to ${maxHtmlFallback} characters.`)
  return { output, bytes }
}

export async function readHtmlOutput(store: Store, devices: Devices, run: StoredRun | undefined, publicationId: string) {
  const output = run?.turn.htmlOutputs?.find(candidate => candidate.id === publicationId)
  if (!run || !output) throw new Error("HTML output unavailable for this turn.")
  try {
    const bytes = store.artifact(output.hash)
    if (bytes.length > maxHtmlBytes || digest(bytes) !== output.hash) throw new Error("The saved HTML output is invalid.")
    return bytes.toString("utf8")
  }
  catch (error) {
    if (!run.runtimeHostId || (error as NodeJS.ErrnoException).code !== "ENOENT") throw error
    const query = new URLSearchParams({ runId: run.id, publicationId })
    const html = await devices.call<unknown>(run.runtimeHostId, `/runs/html-output?${query}`)
    if (typeof html !== "string" || Buffer.byteLength(html) > maxHtmlBytes || digest(html) !== output.hash) {
      throw new Error("The device returned a different HTML output.")
    }
    store.putArtifact(Buffer.from(html))
    return html
  }
}
