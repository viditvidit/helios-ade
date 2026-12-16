import { useMemo } from "react"
import readWorkbook from "read-excel-file/browser"
import { FileTable } from "./FileDelimited"
import { inspectOfficeArchive, useOfficeFile } from "./officeFile"
import { useWorkbenchViewState } from "../useWorkbenchViewState"

// The reader returns dense rows. Check the logical grid size before sparse addresses can expand it.
async function parseWorkbook(bytes: Uint8Array<ArrayBuffer>) {
  const archive = inspectOfficeArchive(bytes, ({ name }) => /\.xml$/i.test(name))
  const parser = new DOMParser()
  const utf8 = new TextDecoder()
  let cells = 0
  for (const part of Object.values(archive)) {
    const xml = utf8.decode(part)
    if (!/<(?:[\w.-]+:)?worksheet[\s>]/.test(xml)) continue
    const sheet = parser.parseFromString(xml, "application/xml")
    const rows = sheet.getElementsByTagNameNS("*", "row")
    let rowNumber = 0, width = 0
    for (const row of rows) {
      rowNumber = Math.max(rowNumber + 1, Number(row.getAttribute("r") ?? 0))
      let column = 0
      for (const cell of row.getElementsByTagNameNS("*", "c")) {
        const address = cell.getAttribute("r")
        const ref = address?.match(/^([A-Z]+)(\d+)$/i)
        if (address && !ref) throw new Error("The workbook contains an invalid cell reference.")
        rowNumber = Math.max(rowNumber, Number(ref?.[2] ?? 0))
        column = ref ? Array.from(ref[1].toUpperCase()).reduce((value, letter) => value * 26 + letter.charCodeAt(0) - 64, 0) : column + 1
        width = Math.max(width, column)
      }
    }
    cells += rowNumber * Math.max(1, width)
    if (!Number.isFinite(cells) || cells > 1_000_000) throw new Error("The workbook exceeds the one-million-cell preview limit.")
  }
  return readWorkbook(bytes, { trim: false })
}

export default function WorkbookViewer({ directory, path, tabId, active }: {
  directory: string; path: string; tabId: string; active: boolean
}) {
  const { view: sheets, error } = useOfficeFile(directory, path, parseWorkbook, active)
  const [selected, setSelected] = useWorkbenchViewState(tabId + ":sheet", 0)
  const index = Math.min(selected, Math.max(0, (sheets?.length ?? 1) - 1))
  const data = sheets?.[index]?.data
  const rows = useMemo(() => data?.map(row => ({
    cells: row.map(value => value instanceof Date ? value.toLocaleString() : String(value ?? "")),
  })) ?? [], [data])
  const columnCount = rows.reduce((count, row) => Math.max(count, row.cells.length), 0)
  if (error) return <p role="alert" className="wrap-anywhere px-3 py-2 text-xs text-destructive">{error}</p>
  if (!sheets) return <p role="status" className="px-3 py-2 text-xs text-muted-foreground">Opening workbook…</p>
  if (!sheets.length) return <p className="px-3 py-2 text-xs text-muted-foreground">This workbook has no worksheets.</p>
  return <FileTable key={index} tabId={`${tabId}:sheet:${index}`} rows={rows} columnCount={columnCount} headers={false}
    label={`Worksheet ${sheets[index].sheet}`} leading={<select aria-label="Worksheet" value={index}
      onChange={event => setSelected(Number(event.target.value))} className="h-6 max-w-full rounded-md bg-muted px-2 text-xs">
      {sheets.map((sheet, number) => <option key={number} value={number}>{sheet.sheet}</option>)}
    </select>} />
}
