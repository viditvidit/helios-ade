import type { GitHubItem, GitHubKind, GitHubReference, GitHubTarget } from "@/shared/github"

export type GitHubLocation = { kind: GitHubKind; item?: GitHubItem; reference?: GitHubReference; linkedRepo?: string; target?: GitHubTarget; create?: true }
