import { ArrowDown01Icon, ArrowLeft01Icon, ArrowRight01Icon, ArrowUp01Icon, Tick02Icon } from "@hugeicons/core-free-icons"
import { DropdownMenu } from "radix-ui"
import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/IconButton"
import { Icon } from "@/components/ui/icon"
import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { useWorkbenchViewState } from "../useWorkbenchViewState"
import { readDelimited, replaceDelimitedCell, sortDelimitedRows, type DelimitedSort, type Delimiter } from "./delimitedFile"

const maxColumns = 100
const maxPageRows = 100
const cellSurface = "block w-full min-w-0 px-3 py-1.5 text-start whitespace-pre-wrap wrap-anywhere"
const rowNumberSurface = "sticky start-0 border-e border-b border-border/30 bg-background px-2.5 text-end text-muted-foreground"

export default function FileDelimited({ text, delimiter, tabId, truncated = false, onChange, onCellEditing }: {
  text: string; delimiter: Delimiter; tabId: string; truncated?: boolean; onChange?: (text: string) => void
  onCellEditing?: (editing: boolean) => void
}) {
  const { rows, columnCount, malformed } = useMemo(() => readDelimited(text, delimiter, truncated), [text, delimiter, truncated])
  return <FileTable rows={rows} columnCount={columnCount} tabId={tabId}
    notice={malformed ? "Some fields have invalid quotes. Open Source to correct them." : undefined}
    onEdit={onChange && !truncated && !malformed ? (row, column, value) =>
      onChange(replaceDelimitedCell(text, delimiter, row, column, value)) : undefined}
    onCellEditing={onCellEditing} />
}

export function FileTable<Row extends { cells: string[] }>({
  rows, columnCount, tabId, headers = true, label = "Delimited table", leading, notice, onEdit, onCellEditing,
}: {
  rows: Row[]; columnCount: number; tabId: string; headers?: boolean; label?: string; leading?: ReactNode; notice?: string
  onEdit?: (row: Row, column: number, value: string) => void; onCellEditing?: (editing: boolean) => void
}) {
  const [firstRowHeader, setFirstRowHeader] = useWorkbenchViewState(tabId + ":table-header", headers)
  const [hidden, setHidden] = useWorkbenchViewState<ReadonlySet<number>>(tabId + ":table-columns", new Set())
  const [sort, setSort] = useWorkbenchViewState<DelimitedSort | undefined>(tabId + ":table-sort", undefined)
  const [page, setPage] = useWorkbenchViewState(tabId + ":table-page", 0)
  const [cell, setCell] = useState<{ row: number; column: number }>()
  const cancelled = useRef(false)
  const stopEditing = useEffectEvent(() => onCellEditing?.(false))
  useEffect(() => () => stopEditing(), [])
  const scroller = useRef<HTMLDivElement>(null)
  const header = firstRowHeader ? rows[0]?.cells : undefined
  const columns = Array.from({ length: Math.min(columnCount, maxColumns) }, (_, index) => ({
    index, label: header?.[index]?.trim() || `Column ${index + 1}`,
  }))
  const visible = columns.filter(({ index }) => !hidden.has(index))
  const items = useMemo(() => {
    const data = firstRowHeader ? rows.slice(1) : rows
    return sort && sort.column < columnCount ? sortDelimitedRows(data, sort) : data.map((row, index) => ({ row, index }))
  }, [rows, firstRowHeader, sort, columnCount])
  const pageSize = Math.min(maxPageRows, Math.max(1, Math.floor(2_000 / Math.max(1, visible.length))))
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize))
  const selectedPage = Math.min(page, pageCount - 1)
  const first = selectedPage * pageSize
  const last = Math.min(first + pageSize, items.length)

  function go(next: number) {
    setPage(next)
    scroller.current?.scrollTo({ top: 0 })
  }

  function toggleSort(column: number) {
    setSort(sort?.column !== column ? { column, direction: "ascending" }
      : sort.direction === "ascending" ? { column, direction: "descending" } : undefined)
    go(0)
  }

  return <section aria-label={label} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-border/30">
    <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border/30 px-2 py-1">
      {leading}
      <Button type="button" size="xs" variant="ghost" aria-pressed={firstRowHeader} className="aria-pressed:bg-accent"
        onClick={() => { setFirstRowHeader(!firstRowHeader); go(0) }}>Header row</Button>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild><Button type="button" size="xs" variant="ghost" disabled={!columns.length}>
          Columns <span className="text-muted-foreground tabular-nums">{visible.length}/{columns.length}</span><Icon icon={ArrowDown01Icon} />
        </Button></DropdownMenu.Trigger>
        <DropdownMenu.Portal><WorkspaceMenu align="start" variant="project" aria-label="Visible columns">
          {columns.map(({ index, label }) => <DropdownMenu.CheckboxItem key={index} checked={!hidden.has(index)}
            onSelect={event => event.preventDefault()} onCheckedChange={checked => setHidden(current => {
              const next = new Set(current)
              if (checked) next.delete(index)
              else next.add(index)
              return next
            })} title={`Column ${index + 1}`}>
            <span className="min-w-0 flex-1 truncate">{label}</span>
            <DropdownMenu.ItemIndicator><Icon icon={Tick02Icon} size={14} /></DropdownMenu.ItemIndicator>
          </DropdownMenu.CheckboxItem>)}
          <DropdownMenu.Separator />
          <DropdownMenu.Item onSelect={() => setHidden(new Set())}>Show all columns</DropdownMenu.Item>
        </WorkspaceMenu></DropdownMenu.Portal>
      </DropdownMenu.Root>
      {sort && <Button type="button" size="xs" variant="ghost" onClick={() => { setSort(undefined); go(0) }}>Clear sort</Button>}
      <div className="ms-auto flex items-center gap-1 text-xs tabular-nums text-muted-foreground">
        <span>{items.length ? `${first + 1}–${last} of ${items.length}` : "0 rows"}</span>
        {pageCount > 1 && <>
          <IconButton label="Previous rows" size="icon-xs" disabled={!selectedPage} onClick={() => go(selectedPage - 1)}><Icon icon={ArrowLeft01Icon} /></IconButton>
          <IconButton label="Next rows" size="icon-xs" disabled={selectedPage >= pageCount - 1} onClick={() => go(selectedPage + 1)}><Icon icon={ArrowRight01Icon} /></IconButton>
        </>}
      </div>
    </div>
    {notice && <p role="status" className="px-3 py-2 text-xs text-muted-foreground">{notice}</p>}
    {columnCount > maxColumns && <p className="px-3 py-2 text-xs text-muted-foreground">Showing the first {maxColumns} of {columnCount} columns.</p>}
    {visible.length > 0 ? <div ref={scroller} className="min-h-0 flex-1 overflow-auto overscroll-contain">
      <table className="w-full table-fixed border-separate border-spacing-0 text-xs">
        <colgroup>
          <col className="w-14" />
          {visible.map(({ index, label }) => <col key={index} style={{ width: `clamp(6rem, ${label.length + 5}ch, 18rem)` }} />)}
        </colgroup>
        <thead className="sticky top-0 z-10 bg-background">
          <tr>
            <th scope="col" className={`${rowNumberSurface} z-10 font-medium`}>Row</th>
            {visible.map(({ label, index }) => {
              const direction = sort?.column === index ? sort.direction : undefined
              return <th key={index} scope="col" aria-sort={direction} className="border-e border-b border-border/30 text-start font-medium last:border-e-0">
                <button type="button" className="flex w-full min-w-0 items-center gap-1.5 px-3 py-2 text-start hover:bg-muted focus-visible:bg-accent"
                  onClick={() => toggleSort(index)} title={`Sort by ${label}`}>
                  <span className="min-w-0 truncate">{label}</span>
                  <span className="size-3 shrink-0" aria-hidden="true">
                    {direction && <Icon icon={direction === "ascending" ? ArrowUp01Icon : ArrowDown01Icon} size={12} />}
                  </span>
                </button>
              </th>
            })}
          </tr>
        </thead>
        <tbody>
          {items.slice(first, last).map(({ row, index }) => <tr key={index} className="group/row hover:bg-muted/40">
            <th scope="row" className={`${rowNumberSurface} z-1 align-top leading-7 font-normal tabular-nums group-hover/row:bg-muted`}>{index + 1}</th>
            {visible.map(({ index: column, label }) => {
              const value = row.cells[column] ?? ""
              const cellLabel = `${label}, row ${index + 1}, column ${column + 1}`
              return <td key={column} className="border-e border-b border-border/30 align-top last:border-e-0">
                {onEdit && cell?.row === index && cell.column === column ? <textarea autoFocus rows={Math.min(5, value.split("\n").length)}
                  aria-label={cellLabel} title="Enter to apply, Shift+Enter for a newline, Escape to cancel" defaultValue={value}
                  className="block w-full min-w-0 resize-y bg-muted px-3 py-1.5 outline-2 -outline-offset-2 outline-ring"
                  onBlur={event => {
                    setCell(undefined)
                    onCellEditing?.(false)
                    if (!cancelled.current) onEdit(row, column, event.currentTarget.value)
                  }}
                  onKeyDown={event => {
                    if (event.nativeEvent.isComposing) return
                    if (event.key === "Escape" || (event.key === "Enter" && !event.shiftKey)) {
                      event.preventDefault()
                      event.stopPropagation()
                      cancelled.current = event.key === "Escape"
                      event.currentTarget.blur()
                    }
                  }} />
                : onEdit ? <button type="button" aria-label={`Edit ${cellLabel}${value ? `: ${value}` : ""}`} className={`${cellSurface} min-h-7 hover:bg-accent focus-visible:bg-accent`}
                  onClick={() => { cancelled.current = false; onCellEditing?.(true); setCell({ row: index, column }) }}>{value}</button>
                : <span className={cellSurface}>{value}</span>}
              </td>
            })}
          </tr>)}
        </tbody>
      </table>
    </div> : <p className="px-3 py-2 text-xs text-muted-foreground">{columns.length ? "All columns are hidden." : "Empty file."}</p>}
  </section>
}
