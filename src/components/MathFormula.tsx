import { memo } from "react"
import katex from "katex"
import "katex/dist/katex.min.css"

export default memo(function MathFormula({ raw }: { raw: string }) {
  const display = !raw.startsWith("\\(")
  const tex = raw.slice(2, -2).trim()
  if (!tex) return raw
  try {
    const html = katex.renderToString(tex, {
      displayMode: display, output: "htmlAndMathml", trust: false, throwOnError: true,
      maxSize: 100, maxExpand: 1000,
    })
    return <span data-math={display ? "display" : "inline"}
      className={display ? "my-2 block overflow-x-auto py-2" : undefined}
      dangerouslySetInnerHTML={{ __html: html }} />
  } catch {
    return raw
  }
})
