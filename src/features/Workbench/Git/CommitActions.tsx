import { useContext, useEffect, useRef, useState, type FormEvent } from "react"
import { DropdownMenu, Popover } from "radix-ui"
import { ArrowDown01Icon } from "@hugeicons/core-free-icons"
import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Input } from "@/components/ui/input"
import { WebLink } from "@/components/WebLink"
import { gitHubRefFromUrl } from "@/shared/github"
import type { WorkspaceRunner } from "@/shared/runner"
import { GitHubLinks } from "@/shared/githubLinks"
import { usePreferences } from "@/shared/PreferencesProvider"
import { useProjectRead } from "../useProjectRead"
import { commitMessage } from "./commitMessage"
import { takePullRequest, usePullRequestRequests } from "./pullRequestRequests"
import type { GitBranches, WorkingTree } from "./projectGit"

// A pull request needs a feature branch, so committing for one on a default branch starts `helios/<subject>` from it.
function featureBranch(message: string, taken: string[]) {
  const slug = message.split("\n")[0].toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40).replace(/-$/, "") || "changes"
  const names = new Set(taken.map(name => name.replace(/^[^/]+\//, "")).concat(taken))
  let name = `helios/${slug}`
  for (let n = 2; names.has(name); n++) name = `helios/${slug}-${n}`
  return name
}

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

export function CommitActions({ tree, locked, threadId, runner, modelId }: { tree: WorkingTree; locked: boolean; threadId?: string; runner?: WorkspaceRunner; modelId?: string }) {
  const writer = runner?.writePullRequest
  const { update: updatePreferences } = usePreferences()
  const openGitHub = useContext(GitHubLinks)
  const [prUrl, setPrUrl] = useState<string>()
  const [action, setAction] = useState(actions[0])
  const openingForm = useRef(false)
  const [open, setOpen] = useState(false)
  const [openedBranch, setOpenedBranch] = useState<string>()
  const [name, setName] = useState("")
  const [feedback, setFeedback] = useState("")
  const branch = tree.data?.branch ?? undefined
  const remotes = useProjectRead<GitBranches>("project_branches", tree.root.directory, "", undefined, tree.revision, tree.access)
  const branchChanged = openedBranch !== branch
  const pushes = action.push || action.pr
  // Without a branch name to ask for, choosing the action runs it: changes are staged if none are, and the message is written from the files.
  const oneClick = !action.branch
  // An unknown remote does not block a one-click action; Git reports a missing remote itself.
  const blocked = (chosen: typeof action) => ((chosen.push || chosen.pr) && remotes.data?.has_remote === false) || (chosen.branch && branchChanged) || tree.busy || locked
    || (chosen.commit && !tree.data?.entries.length) || (chosen.branch && !name.trim()) || ((chosen.push || chosen.pr) && tree.data?.detached && !chosen.branch)
  const disabled = blocked(action)

  function recordChatWork(branch: string | undefined, url?: string) {
    if (!threadId || !branch) return
    const { directory, computerId } = tree.root
    updatePreferences(current => ({
      chatGitWork: { ...current.chatGitWork, [threadId]: { url, branch, directory, computerId, createdAt: Date.now() } },
    }))
  }

  async function createPullRequest(draft: boolean, newBranch?: string) {
    if (tree.busy || locked) return
    setFeedback("")
    setPrUrl(undefined)
    if (!writer || !modelId) { setFeedback("Select a chat model or set a PR writing model under Project → Agents."); return false }
    const success = await tree.createPullRequest(draft, evidence => writer(modelId, evidence), newBranch)
    if (success) {
      const url = tree.actionResult
      setPrUrl(url)
      setFeedback("Pull request created.")
      if (url && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(url)) {
        recordChatWork(newBranch ?? branch, url)
      }
    }
    return success
  }

  async function run(chosen = action) {
    if (chosen.pr && !chosen.commit && !chosen.branch) return void createPullRequest(chosen.draft)
    const expectedBranch = chosen.branch ? openedBranch : branch
    if (blocked(chosen) || !expectedBranch) return
    if (chosen.pr && (!writer || !modelId)) { setFeedback("Select a chat model or set a PR writing model under Project → Agents."); return }
    // Committing for a pull request needs the branch list to tell whether this is a default branch.
    if (chosen.pr && chosen.commit && !remotes.data) { setFeedback("Checking branches. Try again in a moment."); return }
    setFeedback("")
    setPrUrl(undefined)
    const staged = !!tree.data?.has_staged
    const message = chosen.commit ? commitMessage(tree.data?.entries ?? [], staged) : ""
    if (chosen.commit && !staged && !await tree.stageAll()) return
    const branches = remotes.data
    const onDefault = chosen.pr && !chosen.branch && branches?.protected_branches.some(item => item.toLowerCase() === expectedBranch.toLowerCase())
    const newBranch = chosen.branch ? name.trim() : onDefault && branches ? featureBranch(message, [...branches.local, ...branches.remote]) : undefined
    const first = chosen.commit
      ? { kind: "commitChanges" as const, message, expectedBranch, newBranch, push: chosen.push && !chosen.pr }
      : chosen.branch ? { kind: "createBranch" as const, name: name.trim() } : undefined
    if (first && !await tree.act(first)) return
    if (newBranch) recordChatWork(newBranch)
    if (chosen.pr) {
      const success = await createPullRequest(chosen.draft, chosen.commit ? newBranch : undefined)
      if (!success && first) {
        // The commit is done, so a retry should only create the pull request.
        setAction(createPr)
        setFeedback("Committed. Resolve the issue below, then create the pull request.")
      }
      return
    }
    setName("")
    setFeedback(chosen.push ? "Committed and pushed." : chosen.commit ? "Committed staged changes." : "Branch created.")
  }

  // `/pr` from the chat runs Commit, Push & Create PR here, only on the checkout it named, once the checkout and its branches have loaded.
  const prRequest = usePullRequestRequests()
  const branchesRead = Boolean(remotes.data || remotes.error)
  useEffect(() => {
    if (!threadId || !tree.data || tree.busy || !branchesRead || !takePullRequest(threadId, tree.root)) return
    // With nothing to commit, the committed branch goes straight to a pull request.
    const chosen = tree.data.entries.length ? actions[2] : createPr
    setAction(chosen); setOpenedBranch(branch); setOpen(true)
    void run(chosen)
  }, [prRequest, threadId, tree.data, tree.busy, branchesRead]) // eslint-disable-line react-hooks/exhaustive-deps

  const submit = (event: FormEvent) => { event.preventDefault(); void run() }
  const progress = action.pr ? "Committing and creating the pull request…" : action.push ? "Committing and pushing…" : "Committing…"
  const pr = prUrl && gitHubRefFromUrl(prUrl)

  return <div className="inline-flex min-w-0">
    <Popover.Root open={open} onOpenChange={next => { setOpen(next); if (next) setOpenedBranch(branch); else setFeedback("") }}>
      <Popover.Trigger asChild><Button size="xs" className="min-w-0 rounded-e-none" title={action.label} onClick={() => { if (oneClick && !open) void run() }}><span className="truncate">{action.label}</span></Button></Popover.Trigger>
      <Popover.Portal><Popover.Content align="end" sideOffset={5} className="z-50 w-64 rounded-xl border bg-popover p-3 text-popover-foreground shadow-md" aria-label={action.label}>
        <form className="grid gap-2" onSubmit={submit}>
          <span className="truncate text-xs text-muted-foreground" title={tree.root.directory}>{branch} · {tree.root.directory.split("/").filter(Boolean).at(-1)}</span>
          {action.branch && <Input aria-label="New branch name" placeholder="New branch name" value={name} onChange={event => setName(event.target.value)} />}
                    {(tree.actionError || remotes.error) && <p role="alert" className="wrap-anywhere whitespace-pre-line text-xs text-destructive">{tree.actionError || remotes.error}</p>}
          <p role="status" className="empty:hidden text-xs text-muted-foreground">{feedback || (oneClick && tree.busy ? (action.commit ? progress : "Writing and creating the pull request…") : branchChanged && !oneClick ? "The branch changed. Reopen the action." : locked ? "This checkout is in use." : pushes && remotes.data && !remotes.data.has_remote ? "Configure a Git remote to push." : action.commit && !tree.data?.entries.length ? "No changes to commit." : "")}</p>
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
        <DropdownMenu.Item key={option.label} className="text-xs" onSelect={() => { setAction(option); setOpenedBranch(branch); setFeedback(""); setPrUrl(undefined); openingForm.current = true; if (!option.branch) void run(option) }}>{option.label}</DropdownMenu.Item>
      )}</WorkspaceMenu></DropdownMenu.Portal>
    </DropdownMenu.Root>
  </div>
}
