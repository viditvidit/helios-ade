export function WorkspaceBranch({ branch, variant }: { branch: string; variant?: "detail" }) {
  return <span className="flex min-w-0 max-w-full items-center gap-1.5 text-[12px] text-muted-foreground data-[variant=detail]:gap-1" data-variant={variant}>
    <svg className="shrink-0" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
      <path d="M6 8v8m12-8a6 6 0 0 1-6 6H6" />
      <circle cx="6" cy="5" r="3" />
      <circle cx="6" cy="19" r="3" />
      <circle cx="18" cy="5" r="3" />
    </svg>
    <span className={variant === "detail" ? "min-w-0 truncate" : "min-w-0 wrap-anywhere"}>{branch}</span>
  </span>
}
