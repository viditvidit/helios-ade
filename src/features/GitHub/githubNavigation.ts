import type { GitHubItem, GitHubKind, GitHubTarget } from "@/shared/github"

export type GitHubLocation = { kind: GitHubKind; item?: GitHubItem; target?: GitHubTarget; create?: true }
