import { common, createLowlight } from "lowlight"
import dockerfile from "highlight.js/lib/languages/dockerfile"

const syntax = createLowlight({ ...common, dockerfile })
export type CodeNode = ReturnType<typeof syntax.highlight>["children"][number]

export function highlightCode(text: string, grammar?: string) {
  if (!grammar || !syntax.registered(grammar)) return
  try { return syntax.highlight(grammar, text).children }
  catch { return undefined }
}

/** The highlighted text of each line, with the classes that color it. */
export function splitTokens(tokens: CodeNode[]) {
  const lines: { text: string; classes?: string }[][] = [[]]
  function visit(nodes: CodeNode[], classes?: string) {
    for (const node of nodes) {
      if (node.type === "text") {
        node.value.split("\n").forEach((text, index) => {
          if (index) lines.push([])
          if (text) lines[lines.length - 1].push({ text, classes })
        })
      } else if (node.type === "element") {
        const names = node.properties.className
        const nested = Array.isArray(names) ? names.join(" ") : undefined
        visit(node.children, classes && nested ? classes + " " + nested : nested ?? classes)
      }
    }
  }
  visit(tokens)
  return lines
}

export function guessCodeLanguage(text: string) {
  if (!text.trim()) return
  if (/^\s*[{\[]/.test(text)) {
    try { JSON.parse(text); return "json" } catch { /* The snippet may be incomplete. */ }
  }
  try {
    return syntax.highlightAuto(text.slice(0, 4096), {
      subset: ["typescript", "javascript", "python", "bash", "sql", "xml", "css", "rust", "go", "json"],
    }).data?.language
  } catch { return undefined }
}
