import { Badge } from "@/components/ui/badge"
import type { GitHubLabel } from "@/shared/github"

/** Plain tinted badges in each label's GitHub color. The text mixes in the theme foreground so it reads in light and dark. */
export function GitHubLabels({ labels }: { labels: GitHubLabel[] }) {
  if (!labels.length) return null
  return <ul className="flex flex-wrap gap-1" aria-label="Labels">
    {labels.map(({ name, color }) => <li key={name}>
      <Badge className="min-h-5 px-2 py-0.5" style={color ? {
        color: `color-mix(in oklab, #${color} 70%, var(--foreground))`,
        backgroundColor: `color-mix(in oklab, #${color} 15%, transparent)`,
      } : undefined}>{name}</Badge>
    </li>)}
  </ul>
}
