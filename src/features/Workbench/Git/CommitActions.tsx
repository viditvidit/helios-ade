import { useRef, useState, type FormEvent } from "react"
import { DropdownMenu, Popover } from "radix-ui"
import { ArrowDown01Icon } from "@hugeicons/core-free-icons"
import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Input } from "@/components/ui/input"
import { useProjectRead } from "../useProjectRead"
import type { GitBranches, WorkingTree } from "./projectGit"

const actions = [
  { label: "Commit", commit: true, branch: false, push: false },
  { label: "Commit & Push", commit: true, branch: false, push: true },
  { label: "Create Branch", commit: false, branch: true, push: false },
  { label: "Create Branch & Commit", commit: true, branch: true, push: false },
  { label: "Create Branch, Commit & Push", commit: true, branch: true, push: true },
]

export function CommitActions({ tree, locked }: { tree: WorkingTree; locked: boolean }) {
  const [action, setAction] = useState(actions[0])
  const openingForm = useRef(false)
  const [open, setOpen] = useState(false)
  const [openedBranch, setOpenedBranch] = useState<string>()
  const [name, setName] = useState("")
  const [message, setMessage] = useState("")
  const [feedback, setFeedback] = useState("")
  const branch = tree.data?.branch ?? undefined
  const remotes = useProjectRead<GitBranches>("project_branches", open && action.push ? tree.root.directory : undefined, "", undefined, tree.revision, tree.access)
  const branchChanged = openedBranch !== branch
  const disabled = (action.push && !remotes.data?.has_remote) || branchChanged || tree.busy || locked || (action.commit && (!tree.data?.has_staged || !message.trim()))
    || (action.branch && !name.trim()) || (action.push && tree.data?.detached && !action.branch)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (disabled || !openedBranch) return
    setFeedback("")
    const success = await tree.act(action.commit
      ? { kind: "commitChanges", message: message.trim(), expectedBranch: openedBranch, newBranch: action.branch ? name.trim() : undefined, push: action.push }
      : { kind: "createBranch", name: name.trim() })
    if (success) {
      setMessage("")
      setName("")
      setFeedback(action.push ? "Committed and pushed." : action.commit ? "Committed staged changes." : "Branch created.")
    }
  }

  return <div className="inline-flex min-w-0">
    <Popover.Root open={open} onOpenChange={next => { setOpen(next); if (next) setOpenedBranch(branch); setFeedback("") }}>
      <Popover.Trigger asChild><Button size="xs" className="min-w-0 rounded-e-none" title={action.label}><span className="truncate">{action.label}</span></Button></Popover.Trigger>
      <Popover.Portal><Popover.Content align="end" sideOffset={5} className="z-50 w-64 rounded-xl border bg-popover p-3 text-popover-foreground shadow-md" aria-label={action.label}>
        <form className="grid gap-2" onSubmit={submit}>
          <span className="truncate text-xs text-muted-foreground" title={tree.root.directory}>{branch} · {tree.root.directory.split("/").filter(Boolean).at(-1)}</span>
          {action.branch && <Input aria-label="New branch name" placeholder="New branch name" value={name} onChange={event => setName(event.target.value)} />}
          {action.commit && <Input aria-label="Commit message" placeholder="Commit message" value={message} onChange={event => setMessage(event.target.value)} />}
          {(tree.actionError || remotes.error) && <p role="alert" className="wrap-anywhere whitespace-pre-line text-xs text-destructive">{tree.actionError || remotes.error}</p>}
          <p role="status" className="empty:hidden text-xs text-muted-foreground">{feedback || (branchChanged ? "The branch changed. Reopen the action." : locked ? "This checkout is in use." : action.push && remotes.data && !remotes.data.has_remote ? "Configure a Git remote to push." : action.commit && !tree.data?.has_staged ? "Stage files to commit them." : "")}</p>
          <Button size="xs" type="submit" disabled={disabled}>{action.label}</Button>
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
        <DropdownMenu.Item key={option.label} className="text-xs" onSelect={() => { setAction(option); setOpenedBranch(branch); setFeedback(""); openingForm.current = true }}>{option.label}</DropdownMenu.Item>
      )}</WorkspaceMenu></DropdownMenu.Portal>
    </DropdownMenu.Root>
  </div>
}
