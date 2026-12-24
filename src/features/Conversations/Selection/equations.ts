/** The rendered equation that contains a node, if any. */
export function equationAt(target: EventTarget | null) {
  const element = target instanceof Element ? target : target instanceof Node ? target.parentElement : null
  return element?.closest<HTMLElement>("[data-math]") ?? undefined
}

/**
 * The text and HTML of a range with each equation written as its LaTeX source, or undefined when the range has none.
 * A partly selected equation counts as the whole equation, because a slice of the rendered glyphs has no source.
 */
export function withLatexSource(range: Range) {
  const whole = range.cloneRange()
  const first = equationAt(range.startContainer)
  const last = equationAt(range.endContainer)
  if (first) whole.setStartBefore(first)
  if (last) {
    // A triple click ends at the start of the next block. Leave out an equation the selection only touches.
    const inside = document.createRange()
    inside.setStart(last, 0)
    inside.setEnd(range.endContainer, range.endOffset)
    if (last === first || inside.toString()) whole.setEndAfter(last)
    else whole.setEndBefore(last)
  }
  const host = document.createElement("div")
  host.append(whole.cloneContents())
  const equations = host.querySelectorAll<HTMLElement>("[data-math]")
  if (!equations.length) return
  for (const equation of equations) {
    const source = document.createElement("span")
    source.style.whiteSpace = "pre"
    source.textContent = equation.dataset.latex ?? ""
    equation.replaceWith(source)
  }
  // Icon controls have no text to copy.
  for (const button of host.querySelectorAll("button")) if (!button.textContent) button.remove()
  // innerText needs layout to keep the line breaks between blocks.
  host.className = "pointer-events-none fixed inset-x-0 top-0 opacity-0"
  document.body.append(host)
  const text = host.innerText.trim()
  host.remove()
  return { text, html: host.innerHTML }
}
