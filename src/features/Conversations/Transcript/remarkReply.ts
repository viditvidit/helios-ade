import { markdownLineEnding, markdownSpace } from "micromark-util-character"
import type { Construct, State } from "micromark-util-types"
import type { Nodes, Root } from "mdast"
import type { Plugin } from "unified"
import type {} from "remark-parse"
import { staticPreviewFences } from "@/shared/staticPreview"

declare module "micromark-util-types" {
  interface TokenTypeMap {
    latexFormula: "latexFormula"
    latexFormulaData: "latexFormulaData"
  }
}

// Recognize display blocks before Markdown can turn a standalone "=" into a heading.
// Text parsing still handles formulas within prose and leaves single dollars alone.
const dollar = "$".charCodeAt(0)
const slash = "\\".charCodeAt(0)
const backtick = "`".charCodeAt(0)
const formula = (block: boolean): Construct => ({
  concrete: block,
  tokenize(effects, ok, fail) {
    let marker: number
    let close: number
    let length = 0
    let escaped = false
    const openLine = this.now().line
    // Micromark maps each line ending back to a separate Markdown chunk.
    // Keep the outer token intact so sliceSerialize still yields one formula.
    const lineStart: State = code => {
      // The opening line may be lazy: the first line after a list closes the list. Later lines may not.
      const { line } = this.now()
      if (block && line > openLine && this.parser.lazy[line]) return fail(code)
      if (markdownLineEnding(code)) {
        // Paragraph interruption only needs the first line. The real parse requires a close.
        if (this.interrupt) return ok(code)
        effects.enter("lineEnding")
        effects.consume(code)
        effects.exit("lineEnding")
        return lineStart
      }
      effects.enter("latexFormulaData")
      return body(code)
    }
    // Stop at a code span or an oversized, unfinished expression.
    const body: State = code => {
      if (code === null || code === backtick || length++ > 16_384) return fail(code)
      if (markdownLineEnding(code)) {
        effects.exit("latexFormulaData")
        escaped = false
        return lineStart(code)
      }
      if (code === marker && !escaped) {
        effects.consume(code)
        return end
      }
      escaped = code === slash && !escaped
      effects.consume(code)
      return body
    }
    const end: State = code => {
      if (code !== close) {
        escaped = marker === slash
        return body(code)
      }
      effects.consume(code)
      return finish
    }
    const finish: State = code => {
      if (block && markdownSpace(code)) {
        effects.consume(code)
        return finish
      }
      if (block && code !== null && !markdownLineEnding(code)) return fail(code)
      effects.exit("latexFormulaData")
      effects.exit("latexFormula")
      return ok(code)
    }
    return code => {
      if (code !== slash && code !== dollar) return fail(code)
      marker = code
      effects.enter("latexFormula")
      effects.consume(code)
      return second => {
        if (marker === dollar && second === dollar) close = dollar
        else if (!block && marker === slash && second === "(".charCodeAt(0)) close = ")".charCodeAt(0)
        else if (marker === slash && second === "[".charCodeAt(0)) close = "]".charCodeAt(0)
        else return fail(second)
        effects.consume(second)
        return lineStart
      }
    }
  },
})

const text = formula(false)
const display = formula(true)

/** Keeps each table's Markdown beside it, without the indent or quote markers of a surrounding block, so it can be copied. */
function tableSources(node: Nodes, markdown: string) {
  if (node.type === "table" && node.position) {
    const source = markdown.slice(node.position.start.offset, node.position.end.offset).replace(/^[ \t>]+/gm, "")
    node.data = { ...node.data, hProperties: { "data-markdown": source } }
  } else if ("children" in node) for (const child of node.children) tableSources(child, markdown)
}

export const remarkReply: Plugin<[], Root> = function () {
  const data = this.data()
  data.micromarkExtensions ??= []
  data.micromarkExtensions.push({
    flow: { [dollar]: display, [slash]: display },
    text: { [dollar]: text, [slash]: text },
  })
  data.fromMarkdownExtensions ??= []
  data.fromMarkdownExtensions.push({
    enter: {
      codeFencedFence() {
        // Only a closing fence fires while the parser is buffering the code under its parent.
        if (!this.data.flowCodeInside) return
        const block = this.stack.at(-2)
        if (block?.type !== "code" || !block.lang || !staticPreviewFences.includes(block.lang.toLowerCase())) return
        block.data = { hProperties: { "data-preview-title": block.meta?.trim() ?? "" } }
      },
      latexFormula(token) {
        const raw = this.sliceSerialize(token).trimEnd()
        this.enter({ type: "inlineCode", value: raw, data: { hName: "span", hProperties: { "data-latex": raw } } }, token)
      },
    },
    exit: { latexFormula(token) { this.exit(token) } },
  })
  return (tree, file) => tableSources(tree, String(file))
}
