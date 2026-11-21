export function WorkspaceBranch({ branch }: { branch: string }) {
  return <span className="workspace-branch" title={branch}>
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
      <path d="M6 8v8m12-8a6 6 0 0 1-6 6H6" />
      <circle cx="6" cy="5" r="3" />
      <circle cx="6" cy="19" r="3" />
      <circle cx="18" cy="5" r="3" />
    </svg>
    <span>{branch}</span>
  </span>
}
