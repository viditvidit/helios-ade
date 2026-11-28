import type { Root } from "mdast"
import { gitHubShorthand, gitHubShorthandRef, type GitHubRef } from "@/shared/github"

export const gitHubMentionScheme = "helios-github:"

export function gitHubMentionRef(href: string): GitHubRef | undefined {
  try {
    const ref = JSON.parse(decodeURIComponent(href.slice(gitHubMentionScheme.length))) as GitHubRef
    return ref && typeof ref === "object" ? ref : undefined
  } catch { return undefined }
}

/** Links contextual PR and issue references. The reply's checkout supplies a missing repository when opened. */
export function githubMentions() {
  return (tree: Root) => {
    type Node = { type: string; value?: string; children?: Node[]; url?: string }
    function visit(node: Node) {
      if (!node.children || node.type === "link" || node.type === "linkReference") return
      const children: Node[] = []
      for (const child of node.children) {
        if (child.type !== "text") {
          visit(child)
          children.push(child)
          continue
        }
        const value = child.value ?? ""
        let offset = 0
        for (const match of value.matchAll(gitHubShorthand)) {
          const token = match[0]
          const ref = gitHubShorthandRef(match)
          if (!ref) continue
          if (match.index > offset) children.push({ type: "text", value: value.slice(offset, match.index) })
          children.push({ type: "link", url: gitHubMentionScheme + encodeURIComponent(JSON.stringify(ref)), children: [{ type: "text", value: token }] })
          offset = match.index + token.length
        }
        if (offset < value.length) children.push({ type: "text", value: value.slice(offset) })
      }
      node.children = children
    }
    visit(tree as Node)
  }
}
