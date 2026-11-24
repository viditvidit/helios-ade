import {
  Add01Icon, ArrowDown01Icon, ArrowDown02Icon, ArrowUp02Icon, Delete02Icon, Edit03Icon,  GitCommitHorizontalIcon, ReloadIcon,
} from "@hugeicons/core-free-icons"
import { defaultFilter } from "cmdk"
import { Popover } from "radix-ui"
import { useId, useMemo, useRef, useState } from "react"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from "@/components/ui/command"
import { Icon } from "@/components/ui/icon"
import { Input } from "@/components/ui/input"
import { Kbd } from "@/components/ui/kbd"
import { projectName } from "@/features/Sessions"
import { fileRootKey } from "./projectRoots"
import { WorkspaceBranch } from "@/components/WorkspaceBranch"
import type { GitBranches, WorkingTree } from "./projectGit"
import { useProjectRead } from "./useProjectRead"

import { prIcons, prColor } from "./pullRequestStatus"

const remoteActions = [
  { kind: "fetch", label: "Fetch", icon: ReloadIcon, success: "Fetched remotes." },
  { kind: "pull", label: "Pull", icon: ArrowDown02Icon, success: "Pulled latest changes." },
  { kind: "push", label: "Push", icon: ArrowUp02Icon, success: "Pushed current branch." },
] as const

type GitForm = { kind: "commit" } | { kind: "rename" | "delete"; name: string }

export function GitMenu({ trees, running }: { trees: WorkingTree[]; running: boolean }) {
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState<string>()
  const repositories = trees.filter(tree => tree.data?.repository)
  const only = repositories.length === 1 && trees.every(tree => tree.data) ? repositories[0] : undefined
  const selected = open ? repositories.find(tree => fileRootKey(tree.root) === target) : only
  const directory = selected?.root.directory
  const [query, setQuery] = useState("")
  const [form, setForm] = useState<GitForm>()
  const [input, setInput] = useState("")
  const [notice, setNotice] = useState("")
  const searchInput = useRef<HTMLInputElement>(null)
  const formId = useId()
  const { data, revision, busy } = selected ?? {}
  const branches = useProjectRead<GitBranches>("project_branches", directory, "", undefined, revision, selected?.access)
  const prs = useProjectRead<string>("project_branch_prs", branches.data?.has_remote ? directory : undefined, "", undefined, revision, selected?.access)
  const states = useMemo(() => {
    const result = new Map<string, keyof typeof prIcons>()
    for (const line of prs.data?.trim().split("\n") ?? []) {
      const [name, state] = line.split("\t")
      if (state === "open" || state === "draft" || state === "closed" || state === "merged") {
        const previous = result.get(name)
        if (!previous || ((state === "open" || state === "draft") && previous !== "open" && previous !== "draft")) {
          result.set(name, state)
        }
      }
    }
    return result
  }, [prs.data])
  const branch = data?.branch
  const detached = data?.detached
  const label = detached ? `Detached HEAD${branch ? " · " + branch : ""}` : branch ?? trees[0]?.data?.branch ?? "Git"
  const branchGroups = [
    { title: "Local", names: branches.data?.local ?? [], remote: false },
    { title: "Remote", names: branches.data?.remote ?? [], remote: true },
  ]
  const name = query.trim()
  const exactMatch = branchGroups.some((group) => group.names.includes(name)) || (!detached && name === branch)
  const offerCreate = !!branches.data && !!name && !exactMatch
  const matchingGroups = branchGroups.map((group) => ({
    ...group,
    names: group.names.filter((branch) => !name || (exactMatch ? branch === name : defaultFilter(branch, name) > 0)),
  }))
  const commitOpen = form?.kind === "commit"
  const value = input.trim()
  const formDisabled = busy || (commitOpen && !data?.has_staged) || (!commitOpen && running)
    || (form?.kind !== "delete" && !value) || (form?.kind === "rename" && value === form.name)
    || (form && form.kind !== "commit" && isProtected(form.name))

  function isProtected(branch: string) {
    return branches.data?.protected_branches.some((name) => name.toLowerCase() === branch.toLowerCase()) ?? false
  }

  function openForm(next: GitForm) {
    setForm(next)
    setInput(next.kind === "rename" ? next.name : "")
    setNotice("")
  }

  function closeForm() {
    setForm(undefined)
    searchInput.current?.focus()
  }

  async function submitForm() {
    if (!form || formDisabled) return
    setNotice("")
    if (form.kind === "commit") {
      if (!await selected?.act({ kind: "commit", message: value })) return
      setNotice("Committed staged changes.")
    } else {
      const action = form.kind === "rename"
        ? { kind: "renameBranch", name: form.name, newName: value } as const
        : { kind: "deleteBranch", name: form.name } as const
      if (!await selected?.act(action)) return
      if (name === form.name) setQuery("")
      setNotice(form.kind === "rename" ? `Renamed branch to ${value}.` : `Deleted branch ${form.name}.`)
    }
    closeForm()
  }

  async function createBranch() {
    if (!offerCreate || busy || running) return
    setNotice("")
    if (await selected?.act({ kind: "createBranch", name })) setQuery("")
  }

  async function switchBranch(name: string, remote: boolean) {
    if (await selected?.act({ kind: "switchBranch", name, remote })) setQuery("")
  }

  return <Popover.Root open={open} onOpenChange={(next) => {
    setOpen(next)
    if (next) {
      setTarget(only && fileRootKey(only.root))
      setQuery("")
      setForm(undefined)
      setNotice("")
    }
  }}>
    <Popover.Trigger asChild>
      <Button type="button" variant="ghost" size="sm" className="titlebar-git" aria-label={`Git, ${label}`}>
        {branch && !detached && states.has(branch) ? <><Icon icon={prIcons[states.get(branch)!]} className={prColor(states.get(branch))} /><span className="truncate">{label}</span></> : <WorkspaceBranch branch={label} />}
        <Icon icon={ArrowDown01Icon} size={12} />
      </Button>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content side="top" align="start" sideOffset={5} className="git-menu" data-slot="git-menu" aria-label="Git"
        onEscapeKeyDown={(event) => {
          if (!form) return
          event.preventDefault()
          closeForm()
        }}>
        {!selected ? <div role="group" aria-label="Choose Git repository">
          <p className="px-2 py-1 text-xs text-muted-foreground">Repository</p>
          {repositories.map(tree => <Button key={fileRootKey(tree.root)} variant="ghost" size="sm"
            className="w-full justify-start" title={tree.root.directory} onClick={() => {
              setTarget(fileRootKey(tree.root)); setForm(undefined); setQuery(""); setNotice("")
            }}><span className="truncate">{projectName(tree.root.directory)}</span>
            <span className="ms-auto truncate text-xs text-muted-foreground">{tree.data?.branch}</span>
          </Button>)}
        </div> : <>
          {repositories.length > 1 && <Button size="xs" variant="ghost" onClick={() => setTarget(undefined)}>{projectName(selected.root.directory)} · Change repository</Button>}
        <Command shouldFilter={false} label="Find or create a branch" className="h-auto bg-transparent p-0">
          <CommandInput ref={searchInput} autoFocus placeholder="Find or create a branch…" value={query} onValueChange={setQuery}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
              if (offerCreate && matchingGroups.every(({ names }) => !names.length)) {
                event.preventDefault()
                void createBranch()
              }
            }} />
          <CommandList className="mt-1 max-h-[min(16rem,45vh)] px-1">
            {offerCreate && <CommandItem value="create-branch" className="git-menu-option font-medium" data-action="create"
              disabled={busy || running} onSelect={() => void createBranch()}>
              <Icon icon={Add01Icon} />
              <span className="min-w-0 flex-1 truncate">Create branch “{name}”</span>
              <CommandShortcut aria-hidden="true"><Kbd>Enter</Kbd></CommandShortcut>
            </CommandItem>}
            {branches.error ? <p className="git-menu-note" role="alert">{branches.error}</p>
              : !branches.data ? <p className="git-menu-note" role="status">Loading branches…</p>
              : !offerCreate && <CommandEmpty className="py-3 text-muted-foreground">No branches to switch to.</CommandEmpty>}
            {matchingGroups.map(({ title, names, remote }) => names.length > 0 && <CommandGroup key={title} heading={title} className="px-0">
              {names.map((name) => {
                const pr = remote ? (name.startsWith("origin/") ? states.get(name.slice(7)) : undefined) : states.get(name)
                const current = !remote && !detached && name === branch
                const protectedBranch = !remote && isProtected(name)
                return <div key={name} role="presentation" className="git-branch-row">
                  <CommandItem value={`${title} ${name}`} data-checked={current || undefined}
                    className="git-menu-option" data-pr={pr} title={pr ? `${name} · ${pr} pull request` : name} disabled={busy || running || current} onSelect={() => void switchBranch(name, remote)}>
                    {pr ? <Icon icon={prIcons[pr]} /> : <WorkspaceBranch branch="" />}
                    {pr && <span className="sr-only">{pr} pull request</span>}
                    <span className="truncate">{name}</span>
                    {current && <span className="sr-only">Current branch</span>}
                    {protectedBranch && <span className="sr-only">Protected branch</span>}
                  </CommandItem>
                  {!remote && !protectedBranch && <div className="git-branch-controls" onKeyDown={(event) => event.stopPropagation()}>
                    <IconButton size="icon-xs" label={`Rename branch ${name}`}
                      disabled={busy || running} onClick={() => openForm({ kind: "rename", name })}>
                      <Icon icon={Edit03Icon} size={14} />
                    </IconButton>
                    <IconButton size="icon-xs" label={`Delete branch ${name}`}
                      data-action="delete" disabled={busy || running || current} onClick={() => openForm({ kind: "delete", name })}>
                      <Icon icon={Delete02Icon} size={14} />
                    </IconButton>
                  </div>}
                </div>
              })}
            </CommandGroup>)}
          </CommandList>
        </Command>
        {running && <p className="git-menu-note">Branch changes are paused while a session runs.</p>}
        <div className="git-menu-footer" role="group" aria-label="Git actions">
          {data?.has_staged && <Button type="button" variant="ghost" size="xs" data-action="commit" disabled={busy}
            aria-label="Commit staged changes" aria-expanded={commitOpen} aria-controls={commitOpen ? formId : undefined}
            onClick={() => commitOpen ? closeForm() : openForm({ kind: "commit" })}>
            <Icon icon={GitCommitHorizontalIcon} size={15} />Commit
          </Button>}
          {remoteActions.map(({ kind, label, icon, success }) => <Button key={kind} type="button" variant="ghost" size="xs" data-action={kind}
            disabled={busy || !branches.data?.has_remote || (kind !== "fetch" && (detached || !branch)) || (kind === "pull" && running)}
            onClick={async () => {
              setNotice("")
              if (await selected?.act({ kind })) setNotice(success)
            }}><Icon icon={icon} size={15} />{label}</Button>)}
        </div>
        {form && (!commitOpen || data?.has_staged) && <form key={form.kind === "commit" ? form.kind : `${form.kind}:${form.name}`} id={formId} className="git-menu-form" onSubmit={(event) => {
          event.preventDefault()
          void submitForm()
        }}>
          {form.kind === "delete" ? <>
            <p className="git-delete-prompt">Delete local branch <strong>{form.name}</strong>?</p>
            <Button autoFocus variant="ghost" size="xs" type="button" className="ml-auto" onClick={closeForm}>Cancel</Button>
            <Button variant="destructive" data-action="delete" size="xs" type="submit" disabled={formDisabled}>Delete branch</Button>
          </> : <>
            <Input autoFocus aria-label={commitOpen ? "Commit message" : "New branch name"}
              placeholder={commitOpen ? "Commit message" : "New branch name"} value={input}
              onFocus={commitOpen ? undefined : (event) => event.currentTarget.select()}
              onChange={(event) => setInput(event.currentTarget.value)} />
            <Button size="xs" type="submit" disabled={formDisabled}>{commitOpen ? "Commit staged" : "Rename branch"}</Button>
          </>}
        </form>}
        {selected.actionError && <p className="git-menu-note whitespace-pre-line" role="alert">{selected.actionError}</p>}
        {(busy || notice) && <p className="git-menu-note" role="status">{busy ? "Running Git…" : notice}</p>}
        </>}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
}
