import type { Construct, State } from "micromark-util-types"
import type { Plugin } from "unified"
import type {} from "remark-parse"
import { staticPreviewFences } from "@/shared/staticPreview"

declare module "micromark-util-types" {
  interface TokenTypeMap { latexFormula: "latexFormula" }
}

// Tokenize only in Markdown text. Code spans, fences, link destinations and escaped backslashes
// are already handled by the parser. Single dollars stay available for prices and shell variables.
const dollar = "$".charCodeAt(0)
const slash = "\\".charCodeAt(0)
const backtick = "`".charCodeAt(0)
const formula: Construct = {
  tokenize(effects, ok, fail) {
    let marker: number
    let close: number
    let length = 0
    let escaped = false
    // Stop at a code span or an oversized, unfinished expression.
    const body: State = code => {
      if (code === null || code === backtick || length++ > 16_384) return fail(code)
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
      effects.exit("latexFormula")
      return ok
    }
    return code => {
      if (code !== slash && code !== dollar) return fail(code)
      marker = code
      effects.enter("latexFormula")
      effects.consume(code)
      return second => {
        if (marker === dollar && second === dollar) close = dollar
        else if (marker === slash && second === "(".charCodeAt(0)) close = ")".charCodeAt(0)
        else if (marker === slash && second === "[".charCodeAt(0)) close = "]".charCodeAt(0)
        else return fail(second)
        effects.consume(second)
        return body
      }
    }
  },
}

export const remarkReply: Plugin = function () {
  const data = this.data()
  data.micromarkExtensions ??= []
  data.micromarkExtensions.push({ text: { [dollar]: formula, [slash]: formula } })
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
        const raw = this.sliceSerialize(token)
        this.enter({ type: "inlineCode", value: raw, data: { hName: "span", hProperties: { "data-latex": raw } } }, token)
      },
    },
    exit: { latexFormula(token) { this.exit(token) } },
  })
}
