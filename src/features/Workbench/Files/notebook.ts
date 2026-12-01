// Reads a saved Jupyter notebook (nbformat 4) into cells and displayable outputs.
// Outputs are saved data from the notebook's last run. Nothing here executes code.

export type NotebookOutput =
  | { kind: "text"; text: string; stream?: "stdout" | "stderr" }
  | { kind: "error"; name: string; message: string; traceback: string }
  | { kind: "image"; src: string }
  | { kind: "markdown"; text: string }
  | { kind: "html"; html: string }
  | { kind: "unavailable"; reason: string }

export type NotebookCell = {
  kind: "markdown" | "code" | "raw"
  source: string
  count?: number
  outputs: NotebookOutput[]
  attachments: Record<string, string>
}

export type Notebook = { language: string; cells: NotebookCell[] }

type Json = Record<string, unknown>

const ansi = /\u001b\[[0-9;?]*[ -/]*[@-~]/g
const imageTypes = ["image/png", "image/jpeg", "image/gif", "image/webp"]

export function isNotebookPath(path: string) {
  return path.toLowerCase().endsWith(".ipynb")
}

function record(value: unknown): Json | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Json : undefined
}

/** Notebook text fields are a string or an array of lines. */
function joined(value: unknown) {
  if (typeof value === "string") return value
  return Array.isArray(value) && value.every(line => typeof line === "string") ? value.join("") : undefined
}

function imageSource(type: string, value: unknown) {
  const data = joined(value)
  if (data === undefined) return
  if (type === "image/svg+xml") return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(data)}`
  return `data:${type};base64,${data.replace(/\s/g, "")}`
}

/** Pick the richest output this preview can show safely. Script-driven HTML falls back to an image or text. */
function displayOutput(data: Json): NotebookOutput {
  for (const type of [...imageTypes, "image/svg+xml"]) {
    const src = type in data ? imageSource(type, data[type]) : undefined
    if (src) return { kind: "image", src }
  }
  const html = joined(data["text/html"])
  if (html !== undefined && !/<script\b/i.test(html)) return { kind: "html", html }
  const markdown = joined(data["text/markdown"])
  if (markdown !== undefined) return { kind: "markdown", text: markdown }
  const text = joined(data["text/plain"])
  if (text !== undefined) return { kind: "text", text: text.replace(ansi, "") }
  if (html !== undefined) return { kind: "unavailable", reason: "This output runs scripts, which the preview doesn’t run." }
  if (Object.keys(data).some(type => type.includes("widget"))) return { kind: "unavailable", reason: "Interactive widgets aren’t shown in the preview." }
  return { kind: "unavailable", reason: "This output type can’t be shown in the preview." }
}

function output(value: unknown): NotebookOutput | undefined {
  const item = record(value)
  if (!item) return
  if (item.output_type === "stream") {
    const text = joined(item.text)
    return text === undefined ? undefined : { kind: "text", text: text.replace(ansi, ""), stream: item.name === "stderr" ? "stderr" : "stdout" }
  }
  if (item.output_type === "error") {
    const traceback = Array.isArray(item.traceback) ? item.traceback.filter(line => typeof line === "string").join("\n") : ""
    return { kind: "error", name: String(item.ename ?? "Error"), message: String(item.evalue ?? ""), traceback: traceback.replace(ansi, "") }
  }
  if (item.output_type === "execute_result" || item.output_type === "display_data") {
    const data = record(item.data)
    return data ? displayOutput(data) : undefined
  }
}

function attachments(value: unknown) {
  const result: Record<string, string> = {}
  for (const [name, bundle] of Object.entries(record(value) ?? {})) {
    const data = record(bundle)
    const type = data && [...imageTypes, "image/svg+xml"].find(type => type in data)
    const src = type && imageSource(type, data[type])
    if (src) result[name] = src
  }
  return result
}

/** Returns undefined when the text isn't an nbformat 4 notebook, so the caller can show the JSON source. */
export function parseNotebook(text: string): Notebook | undefined {
  let document: Json | undefined
  try { document = record(JSON.parse(text)) } catch { return }
  if (!document || document.nbformat !== 4 || !Array.isArray(document.cells)) return
  const metadata = record(document.metadata)
  const language = record(metadata?.language_info)?.name ?? record(metadata?.kernelspec)?.language
  const cells: NotebookCell[] = []
  for (const value of document.cells) {
    const cell = record(value)
    const source = joined(cell?.source)
    if (!cell || source === undefined) return
    const kind = cell.cell_type === "markdown" || cell.cell_type === "code" ? cell.cell_type : "raw"
    cells.push({
      kind,
      source,
      count: typeof cell.execution_count === "number" ? cell.execution_count : undefined,
      outputs: kind === "code" && Array.isArray(cell.outputs) ? cell.outputs.flatMap(item => output(item) ?? []) : [],
      attachments: attachments(cell.attachments),
    })
  }
  return { language: typeof language === "string" && language ? language : "python", cells }
}
