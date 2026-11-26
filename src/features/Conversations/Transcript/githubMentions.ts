import type { Link, Parents, PhrasingContent, Root } from "mdast"
import { gitHubRepository, type GitHubReference } from "@/shared/github"

const references = /(?<![\w./@-])(?:([a-z\d-]+\/[\w.-]+)#([1-9]\d*)\b|(PR|pull request|issue)\s+#([1-9]\d*)\b|commit\s+([a-f\d]{7,40})\b)/gi
const commitCue = /\bcommit\s+$/i

function link(ref: GitHubReference, child: PhrasingContent): Link {
  return { type: "link", url: "#", data: { hProperties: { "data-github-reference": JSON.stringify(ref) } }, children: [child] }
}

function textReferences(text: string): PhrasingContent[] {
  const parts: PhrasingContent[] = []
  let offset = 0
  for (const match of text.matchAll(references)) {
    const [, repo, qualifiedNumber, cue, typedNumber, sha] = match
    const number = Number(qualifiedNumber ?? typedNumber)
    if (repo && !gitHubRepository.test(repo) || !sha && !Number.isSafeInteger(number)) continue
    const ref: GitHubReference = sha ? { kind: "commit", sha: sha.toLowerCase() } :
      repo ? { kind: "number", repo: repo.toLowerCase(), number } : { kind: cue.toLowerCase() === "issue" ? "issue" : "pull", number }
    if (offset < match.index) parts.push({ type: "text", value: text.slice(offset, match.index) })
    parts.push(link(ref, { type: "text", value: match[0] }))
    offset = match.index + match[0].length
  }
  if (offset < text.length) parts.push({ type: "text", value: text.slice(offset) })
  return parts
}

export function githubMentions() {
  function visit(node: Parents) {
    if (node.type === "link" || node.type === "linkReference") return
    const children: Root["children"] = []
    for (const [index, child] of node.children.entries()) {
      const previous = node.children[index - 1]
      if (child.type === "text") children.push(...textReferences(child.value))
      else if (child.type === "inlineCode" && /^[a-f\d]{7,40}$/i.test(child.value) && previous?.type === "text" && commitCue.test(previous.value)) {
        children.push(link({ kind: "commit", sha: child.value.toLowerCase() }, child))
      } else {
        if ("children" in child) visit(child)
        children.push(child)
      }
    }
    node.children = children
  }
  return (tree: Root) => visit(tree)
}
