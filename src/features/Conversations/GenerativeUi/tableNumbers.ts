/** Reads "1,240", "$12.50", "42 ms" or "98%" as a value and unit, because agents mostly send numbers as text. */
export function readNumber(cell: unknown): { value: number; unit: string } | undefined {
  if (typeof cell === "number") return Number.isFinite(cell) ? { value: cell, unit: "" } : undefined
  if (typeof cell !== "string") return
  const match = /^[~≈]?([+\-−]?)([$€£₹¥]?)(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s?([a-zµ×%]{0,12})$/i.exec(cell.trim())
  if (!match) return
  const [, sign, currency, whole, fraction = "", unit] = match
  const value = Number(whole.replaceAll(",", "") + fraction)
  // "1 file" and "3 files" share a unit; short units such as "ms" keep their s.
  return { value: /[-−]/.test(sign) ? -value : value, unit: currency + (unit.length > 3 ? unit.replace(/s$/i, "") : unit) }
}

const blank = (cell: unknown) => cell == null || (typeof cell === "string" && /^(?:[-–—]|n\/?a)?$/i.test(cell.trim()))
// shortcut: header words and size units mark numbers that name or specify things rather than measure them; let agents opt a column out if these lists miss real tables.
const identifier = /#|^(?:no\.?|number)$|\b(?:id|pr|prs|issue|port|year|line|version|rank|order|step|phase|round|priority|status|code)\b/i
const dimension = /^(?:px|r?em|ch|pt)$/i
const total = (row: readonly unknown[] | undefined) => typeof row?.[0] === "string" && /^(?:grand |sub)?total\b/i.test(row[0].trim())

/** Which columns are numbers, and the share of a bar each row fills where a column's numbers compare on one scale. */
export function numberColumns(headers: readonly unknown[], rows: readonly (readonly unknown[] | undefined)[]) {
  const columns = headers.map((header, index) => {
    const read = rows.map(row => readNumber(row?.[index]))
    const numeric = read.some(Boolean) && rows.every((row, i) => read[i] || blank(row?.[index]))
    // A total would flatten every other row, so it gets no bar.
    const bars = read.map((cell, i) => total(rows[i]) ? undefined : cell)
    const compared = bars.filter(cell => cell !== undefined)
    const values = compared.map(cell => cell.value)
    const unit = compared[0]?.unit ?? ""
    const max = Math.max(...values), min = Math.min(...values)
    const comparable = numeric && !identifier.test(String(header)) && !dimension.test(unit) && compared.length > 2 && min >= 0 && max > min
      && compared.every(cell => cell.unit === unit) && !values.every((value, i) => value === i + 1)
    return { numeric, bars: comparable ? bars : undefined, unit, max }
  })
  // Two columns in one unit, such as before and after, share a scale. Without a unit they may not be comparable, and bars in
  // more than two columns compete with each other, so those tables keep plain numbers.
  const barred = columns.filter(column => column.bars)
  const plain = barred.length > 2 || (barred.length === 2 && barred.some(column => !column.unit))
  return columns.map(({ numeric, bars, unit, max }) => {
    if (!bars || plain) return { numeric }
    const scale = Math.max(max, unit === "%" ? 100 : 0, ...barred.filter(column => column.unit === unit).map(column => column.max))
    return { numeric, shares: bars.map(cell => cell && cell.value / scale) }
  })
}
