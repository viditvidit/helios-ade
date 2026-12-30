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
import { fileRootKey } from "../projectRoots"
import { WorkspaceBranch } from "@/components/WorkspaceBranch"
import { isGitAuthError } from "@/shared/hosts"
import type { ChatWorktreeView } from "@/shared/runtime"
import type { GitBranches, WorkingTree } from "./projectGit"
import { useProjectRead } from "../useProjectRead"

import { prIcons, prColor } from "./pullRequestStatus"

const noteClass = "px-2 py-1 text-[length:12px] wrap-anywhere text-muted-foreground [&[role=alert]]:text-destructive"
const branchAction = "text-muted-foreground disabled:bg-transparent disabled:opacity-55"
const remoteAction = "flex-[1_0_68px] px-1 disabled:bg-transparent disabled:opacity-55"
const deleteAction = "hover:enabled:bg-(--destructive-background) hover:enabled:text-destructive focus-visible:enabled:bg-(--destructive-background) focus-visible:enabled:text-destructive"

const remoteActions = [
  { kind: "fetch", label: "Fetch", icon: ReloadIcon, success: "Fetched remotes." },
  { kind: "pull", label: "Pull", icon: ArrowDown02Icon, success: "Pulled latest changes." },
  { kind: "push", label: "Push", icon: ArrowUp02Icon, success: "Pushed current branch." },
] as const

type GitForm = { kind: "commit" } | { kind: "rename" | "delete"; name: string }

/** Local or a new worktree is chosen before a chat's first message, then shown as recorded. */
export type CheckoutChoice = { runSetup?: (id: string) => Promise<void>; editable: boolean; chosen: boolean; worktree?: ChatWorktreeView; onChange: (worktree: boolean) => void }

export function GitMenu({ trees, checkoutInUse, side = "top", activeTree, onRepository, checkout, computerName, onOpenGitSignIn }: { checkout?: CheckoutChoice; activeTree?: WorkingTree; onRepository?: (tree: WorkingTree) => void; side?: "top" | "bottom"; trees: WorkingTree[]; checkoutInUse?: (computerId: string, directory: string) => boolean; computerName?: (id: string) => string; onOpenGitSignIn?: (computerId: string) => void }) {
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState<string>()
  const repositories = trees.filter(tree => tree.data?.repository)
  const only = repositories.length === 1 && trees.every(tree => tree.data) ? repositories[0] : undefined
  const selected = open ? repositories.find(tree => fileRootKey(tree.root) === target) : activeTree ?? only
  const directory = selected?.root.directory
  const running = selected && checkoutInUse?.(selected.root.computerId, selected.root.directory)
  const [query, setQuery] = useState("")
  const [form, setForm] = useState<GitForm>()
  const [input, setInput] = useState("")
  const [notice, setNotice] = useState("")
  const searchInput = useRef<HTMLInputElement>(null)
  const formId = useId()
  const { data, revision, busy } = selected ?? {}
  // Branches are a quick local read, so they load with the checkout and the list is ready when the menu opens.
  // Pull request states ask GitHub, so hovering or focusing the trigger starts that read instead.
  const [warm, setWarm] = useState(false)
  const branches = useProjectRead<GitBranches>("project_branches", directory, "", undefined, revision, selected?.access)
  const prs = useProjectRead<string>("project_branch_prs", branches.data?.has_remote && (open || warm) ? directory : undefined, "", undefined, revision, selected?.access)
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
  // Default branches lead each group; the rest keep Git's order. Recent lists other local branches by their newest commit.
  const branchGroups = useMemo(() => {
    const defaults = new Set(branches.data?.protected_branches.map(name => name.toLowerCase()))
    const defaultFirst = (names: string[], strip: (name: string) => string) =>
      [...names].sort((a, b) => Number(defaults.has(strip(b).toLowerCase())) - Number(defaults.has(strip(a).toLowerCase())))
    const recent = (branches.data?.recent ?? []).filter(name => name !== branch && !defaults.has(name.toLowerCase()) && branches.data?.local.includes(name))
    return [
      ...recent.length > 1 ? [{ title: "Recent", names: recent, remote: false }] : [],
      { title: "Local", names: defaultFirst(branches.data?.local ?? [], name => name), remote: false },
      { title: "Remote", names: defaultFirst(branches.data?.remote ?? [], name => name.slice(name.indexOf("/") + 1)), remote: true },
    ]
  }, [branches.data, branch])
  const name = query.trim()
  const exactMatch = branchGroups.some((group) => group.names.includes(name)) || (!detached && name === branch)
  const offerCreate = !!branches.data && !!name && !exactMatch
  const matchingGroups = branchGroups.map((group) => ({
    ...group,
    // Search results come from Local and Remote, so Recent steps aside instead of repeating them.
    names: group.title === "Recent" && name ? [] : group.names.filter((branch) => !name || (exactMatch ? branch === name : defaultFilter(branch, name) > 0)),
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

  // Progress and errors sit at the edge away from the trigger. The menu grows from the trigger's far side, so rows stay under the pointer.
  const remoteAuthError = Boolean(selected?.actionError && selected.root.computerId !== "local" && isGitAuthError(selected.actionError))
  const affectedDevice = selected ? computerName?.(selected.root.computerId) ?? selected.root.computerId : undefined
  const status = selected && <>
    {selected.actionError && <div className="space-y-1">
      <p className={`${noteClass} whitespace-pre-line`} role="alert">{selected.actionError}</p>
      {remoteAuthError && onOpenGitSignIn && <div className="flex flex-wrap items-center justify-between gap-2 px-2 pb-1 text-[length:12px] text-muted-foreground">
        <span className="min-w-0 wrap-anywhere">Git credentials failed on {affectedDevice}.</span>
        <Button type="button" size="xs" variant="outline" onClick={() => { setOpen(false); onOpenGitSignIn(selected.root.computerId) }}>Git sign-in</Button>
      </div>}
    </div>}
    {(busy || notice) && <p className={noteClass} role="status">{busy ? "Running Git…" : notice}</p>}
  </>

  return <Popover.Root open={open} onOpenChange={(next) => {
    setOpen(next)
    if (next) {
      setTarget(activeTree ? fileRootKey(activeTree.root) : only && fileRootKey(only.root))
      setQuery("")
      setForm(undefined)
      setNotice("")
    }
  }}>
    <Popover.Trigger asChild>
      <Button type="button" variant="ghost" size="sm" onPointerEnter={() => setWarm(true)} onFocus={() => setWarm(true)} className="h-[26px] min-w-0 flex-[0_1_auto] rounded-full ps-2 pe-1.5 text-[length:12px] text-muted-foreground focus-visible:bg-accent focus-visible:underline focus-visible:underline-offset-[3px]" aria-label={`Git, ${label}`}>
        {branch && !detached && states.has(branch) ? <><Icon icon={prIcons[states.get(branch)!]} className={prColor(states.get(branch))} /><span className="truncate">{label}</span></> : <WorkspaceBranch variant="detail" branch={label} />}
        {checkout?.editable && checkout.chosen && <span className="shrink-0 text-muted-foreground/70">· new worktree</span>}
        <Icon icon={ArrowDown01Icon} size={12} />
      </Button>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content side={side} align="start" sideOffset={5} className="z-50 max-h-(--radix-popover-content-available-height) w-[min(328px,var(--radix-popover-content-available-width))] overflow-auto rounded-2xl border bg-popover p-[5px] text-popover-foreground shadow-[0_6px_24px_rgb(0_0_0/.14)] outline-none" data-slot="git-menu" aria-label="Git"
        onEscapeKeyDown={(event) => {
          if (!form) return
          event.preventDefault()
          closeForm()
        }}>
        {checkout && (checkout.editable ? <div role="group" aria-label="Checkout" className="flex gap-1 p-1">
          {([[false, "Local", "Work in the selected folder"], [true, "New worktree", "New branch from the current commit. Uncommitted changes stay in the folder."]] as const).map(([worktree, text, hint]) =>
            <Button key={text} type="button" size="xs" variant={checkout.chosen === worktree ? "secondary" : "ghost"} aria-pressed={checkout.chosen === worktree} title={hint}
              className="flex-1" onClick={() => checkout.onChange(worktree)}>{text}</Button>)}
        </div> : (checkout.worktree || checkout.chosen) && <p className={noteClass} title={checkout.worktree?.directory}>
          {checkout.worktree?.state === "ready" ? `Worktree · ${checkout.worktree.branch}` : checkout.worktree?.error ?? "This chat’s worktree is being created"}
          {checkout.worktree?.state === "ready" && checkout.runSetup && <Button size="xs" variant="ghost" onClick={() => void checkout.runSetup!(checkout.worktree!.threadId).catch(error => setNotice(String(error)))}>Run setup</Button>}</p>)}
        {!selected ? <div role="group" aria-label="Choose Git repository">
          <p className="px-2 py-1 text-xs text-muted-foreground">Repository</p>
          {repositories.map(tree => <Button key={fileRootKey(tree.root)} variant="ghost" size="sm"
            className="w-full justify-start" title={tree.root.directory} onClick={() => {
              onRepository?.(tree); setTarget(fileRootKey(tree.root)); setForm(undefined); setQuery(""); setNotice("")
            }}><span className="truncate">{projectName(tree.root.directory)}</span>
            <span className="ms-auto truncate text-xs text-muted-foreground">{tree.data?.branch}</span>
          </Button>)}
        </div> : <>
          {side === "top" && status}
          {repositories.length > 1 && <Button size="xs" variant="ghost" onClick={() => setTarget(undefined)}>{projectName(selected.root.directory)} · Change repository</Button>}
        <Command shouldFilter={false} label="Find or create a branch" className="h-auto bg-transparent p-0">
          <div className="[--radius:14px]">
            <CommandInput ref={searchInput} autoFocus placeholder="Find or create a branch…" value={query} onValueChange={setQuery}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
                if (offerCreate && matchingGroups.every(({ names }) => !names.length)) {
                  event.preventDefault()
                  void createBranch()
                }
              }} />
          </div>
          <CommandList className="mt-1 max-h-[min(16rem,45vh)] px-1">
            {offerCreate && <CommandItem value="create-branch" className="min-h-[30px] rounded-xl font-medium" data-action="create"
              disabled={busy || running} onSelect={() => void createBranch()}>
              <Icon icon={Add01Icon} className="text-(--success)" />
              <span className="min-w-0 flex-1 truncate">Create branch “{name}”</span>
              <CommandShortcut className="invisible group-data-selected/command-item:visible" aria-hidden="true"><Kbd>Enter</Kbd></CommandShortcut>
            </CommandItem>}
            {branches.error ? <p className={noteClass} role="alert">{branches.error}</p>
              : !branches.data ? <p className={noteClass} role="status">Loading branches…</p>
              : !offerCreate && <CommandEmpty className="py-3 text-muted-foreground">No branches to switch to.</CommandEmpty>}
            {matchingGroups.map(({ title, names, remote }) => names.length > 0 && <CommandGroup key={title} heading={title} className="px-0">
              {names.map((name) => {
                const pr = remote ? (name.startsWith("origin/") ? states.get(name.slice(7)) : undefined) : states.get(name)
                const current = !remote && !detached && name === branch
                const protectedBranch = !remote && isProtected(name)
                return <div key={name} role="presentation" className="flex min-w-0 items-center gap-0.5 rounded-xl pe-[3px] focus-within:bg-muted has-[[data-selected=true]]:bg-muted">
                  <CommandItem value={`${title} ${name}`} data-checked={current || undefined}
                    className="min-h-[30px] min-w-0 flex-1 rounded-xl bg-transparent data-selected:bg-transparent data-[checked=true]:opacity-100" title={pr ? `${name} · ${pr} pull request` : name} disabled={busy || running || current} onSelect={() => void switchBranch(name, remote)}>
                    {pr ? <Icon icon={prIcons[pr]} className={prColor(pr)} /> : <WorkspaceBranch branch="" />}
                    {pr && <span className="sr-only">{pr} pull request</span>}
                    <span className="truncate">{name}</span>
                    {current && <span className="sr-only">Current branch</span>}
                    {protectedBranch && <span className="sr-only">Protected branch</span>}
                  </CommandItem>
                  {!remote && !protectedBranch && <div className="flex shrink-0 gap-0.5" onKeyDown={(event) => event.stopPropagation()}>
                    <IconButton className={branchAction} size="icon-xs" label={`Rename branch ${name}`}
                      disabled={busy || running} onClick={() => openForm({ kind: "rename", name })}>
                      <Icon icon={Edit03Icon} size={14} />
                    </IconButton>
                    <IconButton className={`${branchAction} ${deleteAction}`} size="icon-xs" label={`Delete branch ${name}`}
                      data-action="delete" disabled={busy || running || current} onClick={() => openForm({ kind: "delete", name })}>
                      <Icon icon={Delete02Icon} size={14} />
                    </IconButton>
                  </div>}
                </div>
              })}
            </CommandGroup>)}
          </CommandList>
        </Command>
        {running && <p className={noteClass}>Branch changes are available when the run on this checkout finishes or is reconciled.</p>}
        <div className="flex flex-wrap gap-1 p-1" role="group" aria-label="Git actions">
          {data?.has_staged && <Button type="button" variant="ghost" size="xs" className={remoteAction} data-action="commit" disabled={busy}
            aria-label="Commit staged changes" aria-expanded={commitOpen} aria-controls={commitOpen ? formId : undefined}
            onClick={() => commitOpen ? closeForm() : openForm({ kind: "commit" })}>
            <Icon icon={GitCommitHorizontalIcon} size={15} className="text-(--success)" />Commit
          </Button>}
          {remoteActions.map(({ kind, label, icon, success }) => <Button key={kind} type="button" variant="ghost" size="xs" className={remoteAction} data-action={kind}
            disabled={busy || !branches.data?.has_remote || (kind !== "fetch" && (detached || !branch)) || (kind === "pull" && running)}
            onClick={async () => {
              setNotice("")
              if (await selected?.act({ kind })) setNotice(success)
            }}><Icon icon={icon} size={15} className={kind === "pull" ? "text-(--syntax-name)" : kind === "push" ? "text-(--syntax-keyword)" : "text-muted-foreground"} />{label}</Button>)}
        </div>
        {form && (!commitOpen || data?.has_staged) && <form key={form.kind === "commit" ? form.kind : `${form.kind}:${form.name}`} id={formId} className="flex flex-wrap items-center gap-1.5 px-2 py-1" onSubmit={(event) => {
          event.preventDefault()
          void submitForm()
        }}>
          {form.kind === "delete" ? <>
            <p className="basis-full text-[length:12px] wrap-anywhere">Delete local branch <strong>{form.name}</strong>?</p>
            <Button autoFocus variant="ghost" size="xs" type="button" className="ml-auto" onClick={closeForm}>Cancel</Button>
            <Button variant="destructive" className={`${deleteAction} enabled:text-destructive`} data-action="delete" size="xs" type="submit" disabled={formDisabled}>Delete branch</Button>
          </> : <>
            <Input className="h-[30px] flex-[1_1_130px] rounded-xl" autoFocus aria-label={commitOpen ? "Commit message" : "New branch name"}
              placeholder={commitOpen ? "Commit message" : "New branch name"} value={input}
              onFocus={commitOpen ? undefined : (event) => event.currentTarget.select()}
              onChange={(event) => setInput(event.currentTarget.value)} />
            <Button size="xs" type="submit" disabled={formDisabled}>{commitOpen ? "Commit staged" : "Rename branch"}</Button>
          </>}
        </form>}
        {side !== "top" && status}
        </>}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
}
