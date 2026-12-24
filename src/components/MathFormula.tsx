import { memo } from "react"
import katex from "katex"
import "katex/dist/katex.min.css"
import { CopyButton } from "@/components/CopyButton"

export default memo(function MathFormula({ raw }: { raw: string }) {
  const display = !raw.startsWith("\\(")
  const tex = raw.slice(2, -2).trim()
  if (!tex) return raw
  try {
    const html = katex.renderToString(tex, {
      displayMode: display, output: "htmlAndMathml", trust: false, throwOnError: true,
      maxSize: 100, maxExpand: 1000,
    })
    // Selection and copy read the source from data-latex.
    const equation = <span data-math={display ? "display" : "inline"} data-latex={raw}
      className={display ? "block overflow-x-auto py-2" : undefined}
      dangerouslySetInnerHTML={{ __html: html }} />
    if (!display) return equation
    return <span className="group/math relative my-2 block">
      {equation}
      <span className="absolute end-0 top-0 rounded-md bg-background/80 opacity-0 group-hover/math:opacity-100 focus-within:opacity-100">
        <CopyButton text={tex} content="LaTeX" />
      </span>
    </span>
  } catch {
    return raw
  }
})
