import type { Nodes, Root } from "mdast"
import remarkParse from "remark-parse"
import { unified, type PluggableList } from "unified"

const defines = (node: Nodes): boolean => node.type === "definition" || node.type === "footnoteDefinition" ||
  ("children" in node && node.children.some(defines))

/** Cache one message's completed top-level nodes. Remark decides where lists,
 * fences, tables and display expressions end, including nested constructs. */
export function replyBlocks(plugins: PluggableList) {
  const parser = unified().use(remarkParse).use(plugins).freeze()
  let previous = ""
  let offset = 0
  let completed: Root[] = []
  let global = false
  return (source: string) => {
    if (!source.startsWith(previous)) {
      offset = 0
      completed = []
      global = false
    }
    previous = source
    let tail = source.slice(offset)
    let tree = parser.runSync(parser.parse(tail), tail) as Root
    // A definition can change references (even in lists) anywhere above it, and footnotes are numbered
    // across the message, so keep the whole document together from then on. Code that only looks like one doesn't count.
    if (!global && ((tail.includes("]:") && defines(tree)) || tail.includes("\uFEFF"))) {
      global = true
      if (offset) {
        offset = 0
        completed = []
        tail = source
        tree = parser.runSync(parser.parse(tail), tail) as Root
      }
    }
    if (global) return [tree]

    const blocks = completed.concat(tree.children.map(node => ({ type: "root" as const, children: [node] })))
    // Only commit a boundary once the next block has actually started after a
    // blank line. A partial ordered marker can still extend the previous list.
    // An unmatched display opener can swallow later blocks when it closes.
    let keep = 0
    for (let i = 1; i < tree.children.length; i++) {
      const prior = tree.children[i - 1]
      const start = tree.children[i].position?.start
      const end = prior.position?.end
      if (!start?.offset || !end) continue
      if (prior.type !== "code" && prior.type !== "inlineCode" &&
        /\$\$|\\\[/.test(tail.slice(prior.position?.start.offset, end.offset))) break
      if (start.line <= end.line + 1) continue
      const boundary = start.offset - start.column + 1
      if (/^[ \t]*\d{1,9}$/.test(tail.slice(boundary))) break
      offset = source.length - tail.length + boundary
      keep = i
    }
    if (keep) completed = blocks.slice(0, completed.length + keep)
    return blocks
  }
}
