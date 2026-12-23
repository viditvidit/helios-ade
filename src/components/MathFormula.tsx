import { memo } from "react"
import katex from "katex"

/** Native MathML keeps formulas selectable and uses the system's math fonts. */
export default memo(function MathFormula({ raw }: { raw: string }) {
  const display = !raw.startsWith("\\(")
  const tex = raw.slice(2, -2).trim()
  if (!tex) return raw
  try {
    const html = katex.renderToString(tex, {
      displayMode: display, output: "mathml", trust: false, throwOnError: true,
      maxSize: 100, maxExpand: 1000,
    })
    return <span data-math={display ? "display" : "inline"}
      className={display ? "my-2 block overflow-x-auto py-1 text-center" : "inline-block max-w-full align-baseline"}
      dangerouslySetInnerHTML={{ __html: html }} />
  } catch {
    return raw
  }
})
