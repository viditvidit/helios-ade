import { useContext, useRef, useState, type FormEvent } from "react"
import { DropdownMenu, Popover } from "radix-ui"
import { ArrowDown01Icon } from "@hugeicons/core-free-icons"
import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Input } from "@/components/ui/input"
import { WebLink } from "@/components/WebLink"
import { gitHubRefFromUrl } from "@/shared/github"
import { GitHubLinks } from "@/shared/githubLinks"
import { useProjectRead } from "../useProjectRead"
import { commitMessage } from "./commitMessage"
import type { GitBranches, WorkingTree } from "./projectGit"

// `pr` pushes the branch if needed, then opens a pull request with the checkout's GitHub CLI. Its title and description come from the commits, so a pull request without a commit takes no input and runs when chosen.
const createPr = { label: "Create Pull Request", commit: false, branch: false, push: false, pr: true, draft: false }
const actions = [
  { label: "Commit", commit: true, branch: false, push: false, pr: false, draft: false },
  { label: "Commit & Push", commit: true, branch: false, push: true, pr: false, draft: false },
  { label: "Commit, Push & Create PR", commit: true, branch: false, push: true, pr: true, draft: false },
  createPr,
  { ...createPr, label: "Create Draft Pull Request", draft: true },
  { label: "Create Branch", commit: false, branch: true, push: false, pr: false, draft: false },
  { label: "Create Branch & Commit", commit: true, branch: true, push: false, pr: false, draft: false },
  { label: "Create Branch, Commit & Push", commit: true, branch: true, push: true, pr: false, draft: false },
]

export function CommitActions({ tree, locked, threadId }: { tree: WorkingTree; locked: boolean; threadId?: string }) {
  const openGitHub = useContext(GitHubLinks)
  const [prUrl, setPrUrl] = useState<string>()
  const [action, setAction] = useState(actions[0])
  const openingForm = useRef(false)
  const [open, setOpen] = useState(false)
  const [openedBranch, setOpenedBranch] = useState<string>()
  const [name, setName] = useState("")
  const [feedback, setFeedback] = useState("")
  const branch = tree.data?.branch ?? undefined
  const remotes = useProjectRead<GitBranches>("project_branches", open && (action.push || action.pr) ? tree.root.directory : undefined, "", undefined, tree.revision, tree.access)
  const branchChanged = openedBranch !== branch
  const pushes = action.push || action.pr
  const prOnly = action.pr && !action.commit && !action.branch
  // Without a branch name to ask for, choosing the action runs it: changes are staged if none are, and the message is written from the files.
  const oneClick = !action.branch
  const disabled = (pushes && !remotes.data?.has_remote) || (!oneClick && branchChanged) || tree.busy || locked || (action.commit && !tree.data?.entries.length)
    || (action.branch && !name.trim()) || (pushes && tree.data?.detached && !action.branch)

  async function createPullRequest(draft: boolean) {
    if (tree.busy || locked) return
    setFeedback("")
    setPrUrl(undefined)
    if (await tree.act({ kind: "createPr", draft })) { setPrUrl(tree.actionResult); setFeedback("Pull request created.") }
  }

  async function run() {
    if (prOnly) return void createPullRequest(action.draft)
    const expectedBranch = oneClick ? branch : openedBranch
    if (disabled || !expectedBranch) return
    setFeedback("")
    setPrUrl(undefined)
    const staged = !!tree.data?.has_staged
    const message = action.commit ? commitMessage(tree.data?.entries ?? [], staged) : ""
    if (action.commit && !staged && !await tree.stageAll()) return
    const first = action.commit
      ? { kind: "commitChanges" as const, message, expectedBranch, newBranch: action.branch ? name.trim() : undefined, push: action.push }
      : action.branch ? { kind: "createBranch" as const, name: name.trim() } : undefined
    if (first && !await tree.act(first)) return
    if (action.pr) {
      const success = await tree.act({ kind: "createPr", draft: action.draft })
      if (success) {
        setPrUrl(tree.actionResult)
        setFeedback("Pull request created.")
      } else if (first) {
        // The commit and push are done, so a retry should only create the pull request.
        setAction(createPr)
        setFeedback("Committed and pushed. Fix the problem below, then create the pull request.")
      }
      return
    }
    setName("")
    setFeedback(action.push ? "Committed and pushed." : action.commit ? "Committed staged changes." : "Branch created.")
  }

  const submit = (event: FormEvent) => { event.preventDefault(); void run() }
  const progress = action.pr ? "Committing, pushing and creating the pull request…" : action.push ? "Committing and pushing…" : "Committing…"
  const pr = prUrl && gitHubRefFromUrl(prUrl)

  return <div className="inline-flex min-w-0">
    <Popover.Root open={open} onOpenChange={next => { setOpen(next); if (next) setOpenedBranch(branch); setFeedback("") }}>
      <Popover.Trigger asChild><Button size="xs" className="min-w-0 rounded-e-none" title={action.label} onClick={() => { if (oneClick && !open) void run() }}><span className="truncate">{action.label}</span></Button></Popover.Trigger>
      <Popover.Portal><Popover.Content align="end" sideOffset={5} className="z-50 w-64 rounded-xl border bg-popover p-3 text-popover-foreground shadow-md" aria-label={action.label}>
        <form className="grid gap-2" onSubmit={submit}>
          <span className="truncate text-xs text-muted-foreground" title={tree.root.directory}>{branch} · {tree.root.directory.split("/").filter(Boolean).at(-1)}</span>
          {action.branch && <Input aria-label="New branch name" placeholder="New branch name" value={name} onChange={event => setName(event.target.value)} />}
                    {(tree.actionError || remotes.error) && <p role="alert" className="wrap-anywhere whitespace-pre-line text-xs text-destructive">{tree.actionError || remotes.error}</p>}
          <p role="status" className="empty:hidden text-xs text-muted-foreground">{feedback || (oneClick && tree.busy ? (action.commit ? progress : "Creating the pull request from your commits…") : branchChanged && !oneClick ? "The branch changed. Reopen the action." : locked ? "This checkout is in use." : pushes && remotes.data && !remotes.data.has_remote ? "Configure a Git remote to push." : action.commit && !tree.data?.entries.length ? "No changes to commit." : "")}</p>
          {prUrl && (pr && openGitHub && threadId
            ? <Button size="xs" type="button" variant="secondary" onClick={() => openGitHub(pr, { computerId: tree.root.computerId, directory: tree.root.directory }, threadId)}>Open pull request</Button>
            : <WebLink href={prUrl}>Open pull request</WebLink>)}
          {(!oneClick || (tree.actionError && !tree.busy)) && <Button size="xs" type="submit" disabled={oneClick ? tree.busy || locked : disabled}>{oneClick ? "Try again" : action.label}</Button>}
        </form>
      </Popover.Content></Popover.Portal>
    </Popover.Root>
    <DropdownMenu.Root><DropdownMenu.Trigger asChild><Button size="xs" aria-label="Choose Git action" className="rounded-s-none border-s border-background/30 px-1"><Icon icon={ArrowDown01Icon} size={12} /></Button></DropdownMenu.Trigger>
      <DropdownMenu.Portal><WorkspaceMenu align="end" variant="project" onCloseAutoFocus={event => {
        if (!openingForm.current) return
        event.preventDefault()
        openingForm.current = false
        setOpen(true)
      }}>{actions.map(option =>
        <DropdownMenu.Item key={option.label} className="text-xs" onSelect={() => { setAction(option); setOpenedBranch(branch); setFeedback(""); setPrUrl(undefined); openingForm.current = true; if (option.pr && !option.commit && !option.branch) void createPullRequest(option.draft) }}>{option.label}</DropdownMenu.Item>
      )}</WorkspaceMenu></DropdownMenu.Portal>
    </DropdownMenu.Root>
  </div>
}
