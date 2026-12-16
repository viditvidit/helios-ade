import Papa from "papaparse"

export type Delimiter = "," | "\t"
export type DelimitedRow = { cells: string[]; start: number; end: number; newline: string }

export function readDelimited(text: string, delimiter: Delimiter, truncated: boolean) {
  const rows: DelimitedRow[] = []
  const bom = text.startsWith("\uFEFF") ? 1 : 0
  let start = bom
  let columnCount = 0
  let malformed = false
  Papa.parse<string[]>(text, {
    delimiter,
    step({ data: cells, errors, meta }) {
      const end = meta.cursor + bom
      const newline = text.slice(end - meta.linebreak.length, end) === meta.linebreak ? meta.linebreak : ""
      // The parser emits a zero-length row after a final newline. A truncated read can end mid-record.
      if (end === start || (truncated && end === text.length && (!newline || errors.length))) return
      rows.push({ cells, start, end, newline })
      start = end
      columnCount = Math.max(columnCount, cells.length)
      malformed ||= errors.length > 0
    },
  })
  return { rows, columnCount, malformed }
}

export function replaceDelimitedCell(text: string, delimiter: Delimiter, row: DelimitedRow, column: number, value: string) {
  if (value === (row.cells[column] ?? "")) return text
  const cells = Array.from({ length: Math.max(row.cells.length, column + 1) }, (_, index) =>
    index === column ? value : row.cells[index] ?? "")
  const line = Papa.unparse([cells], { delimiter, quotes: cells.length === 1 && value === "" })
  return text.slice(0, row.start) + line + row.newline + text.slice(row.end)
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" })
const numberLike = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i
export type DelimitedSort = { column: number; direction: "ascending" | "descending" }

export function sortDelimitedRows<Row extends { cells: string[] }>(rows: Row[], { column, direction }: DelimitedSort) {
  const items = rows.map((row, index) => ({ row, index, value: row.cells[column]?.trim() ?? "" }))
  const numeric = items.every(({ value }) => !value || (numberLike.test(value) && Number.isFinite(Number(value))))
  const sign = direction === "ascending" ? 1 : -1
  return items.sort((a, b) => {
    if (Boolean(a.value) !== Boolean(b.value)) return a.value ? -1 : 1
    if (!a.value) return 0
    return sign * (numeric ? Number(a.value) - Number(b.value) : collator.compare(a.value, b.value))
  })
}
