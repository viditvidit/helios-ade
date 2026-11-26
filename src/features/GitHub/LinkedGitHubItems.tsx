import { WebLink } from "@/components/WebLink"
import { Button } from "@/components/ui/button"
import { gitHubItemUrl, type GitHubLink } from "@/shared/github"
export function LinkedGitHubItems({ items, threadId, unlink }: { items: GitHubLink[]; threadId: string; unlink?: (index: number) => void }) {
  return <section className="mb-4 flex flex-wrap items-center gap-2 text-xs" aria-label="Linked GitHub items">
    <span className="text-muted-foreground">Linked items</span>
    {items.map((item, index) => <div className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-md border border-border/30 px-2 py-1" key={`${item.repo}:${item.kind}:${item.number}`}>
      <WebLink href={gitHubItemUrl(item)} truncate checkout={{ directory: item.directory, hostId: item.hostId, threadId }}>{item.kind === "pull" ? "PR" : "Issue"} #{item.number} · {item.title}</WebLink>
      {unlink && <Button size="xs" className="h-5 shrink-0 px-1" variant="ghost" onClick={() => unlink(index)} aria-label={`Unlink ${item.repo} #${item.number}`}>×</Button>}
    </div>)}
  </section>
}
