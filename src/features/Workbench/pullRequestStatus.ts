import { GitMergeIcon, GitPullRequestIcon, GitPullRequestClosedIcon, GitPullRequestDraftIcon } from "@hugeicons/core-free-icons"

export const prIcons = { open: GitPullRequestIcon, merged: GitMergeIcon, closed: GitPullRequestClosedIcon, draft: GitPullRequestDraftIcon } as const

export function prColor(state?: keyof typeof prIcons) {
  return state === "merged" ? "text-(--syntax-keyword)" : state === "open" ? "text-(--success)" : state === "closed" ? "text-destructive" : "text-muted-foreground"
}
