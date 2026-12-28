import { ArrowDown02Icon } from "@hugeicons/core-free-icons"
import { useEffect, useId, useState, type ReactNode } from "react"
import { AgentIcon } from "@/components/AgentIcon"
import { DeviceIcon } from "@/components/DeviceIcon"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Icon } from "@/components/ui/icon"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { moveLimit, moveRunning, moveSize, type ChatMoveAccess, type ChatMoveReview, type ChatMoveView, type MoveNeedsCheckout } from "@/shared/chatMove"
import { modelRunsOn } from "@/shared/devices"
import type { WorkspaceComputer } from "@/shared/hosts"
import type { Model } from "@/shared/runner"

const sizeLabel = (bytes: number) => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`
const count = (value: number, one: string) => `${value.toLocaleString()} ${one}${value === 1 ? "" : "s"}`
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error)
const accountOf = (model: Model) => model.id.split("/")[0]
const status = { added: "Added", modified: "Changed", deleted: "Deleted" }

export function moveStatus(move: ChatMoveView, destination: string) {
  if (move.state === "capturing") return "Capturing commits and edits…"
  if (move.state === "sending") return `Sending the code to ${destination}…`
  if (move.state === "unpacking") return `Creating and verifying the worktree on ${destination}…`
  if (move.state === "uncertain") return `Helios could not confirm whether the move to ${destination} finished. ${move.error ?? ""}`.trim()
  if (move.state === "failed") return move.error ?? "The move failed. The chat stayed on its original computer."
  return `The chat now continues on ${destination}.`
}

/** The model the chat uses today, on an account of the destination computer when it has one. */
function matchingModel(models: readonly Model[], current?: Model, preferred?: string) {
  return models.find(model => current && model.name === current.name && model.providerKind === current.providerKind && model.agentId === current.agentId)
    ?? models.find(model => model.id === preferred) ?? models[0]
}

function Section({ title, detail, action, children }: { title: string; detail?: string; action?: ReactNode; children: ReactNode }) {
  return <section className="flex flex-col gap-1.5">
    <div className="flex min-h-6 items-center justify-between gap-3">
      <h3 className="text-sm font-medium">{title}{detail && <span className="ms-1.5 font-normal text-muted-foreground tabular-nums">{detail}</span>}</h3>
      {action}
    </div>
    <ul className="max-h-36 divide-y divide-border/30 overflow-y-auto rounded-lg border border-border/30 text-xs">{children}</ul>
  </section>
}

function Place({ computerId, name, directory, branch, note }: { computerId: string; name: string; directory: string; branch?: string; note?: string }) {
  return <div className="flex min-w-0 items-start gap-2">
    <DeviceIcon computerId={computerId} kind={computerId === "local" ? "computer" : "server"} className="mt-0.5 shrink-0" />
    <div className="min-w-0">
      <p>{name}{note && <span className="ms-1.5 text-xs text-muted-foreground">{note}</span>}</p>
      <p className="text-xs text-muted-foreground wrap-anywhere">{directory}{branch && ` · ${branch}`}</p>
    </div>
  </div>
}

export function ContinueOnDialog({ chat, sourceId, initialDestination, moves, computers: listComputers, computerName, models, defaultModel, onSetup, onDevices, close, restoreFocus }: {
  chat: { id: string; title: string; modelId?: string }
  sourceId: string
  initialDestination?: string
  moves: ChatMoveAccess
  computers: () => Promise<WorkspaceComputer[]>
  computerName: (id: string) => string
  models: readonly Model[]
  defaultModel: (computerId: string) => string | undefined
  /** Opens the project's checkout setup for a computer that has no matching folder. */
  onSetup: (computerId: string) => void
  onDevices: () => void
  close: () => void
  restoreFocus: () => void
}) {
  const id = useId()
  const [computers, setComputers] = useState<WorkspaceComputer[]>()
  const [destination, setDestination] = useState(initialDestination)
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<ChatMoveReview | MoveNeedsCheckout>()
  const [error, setError] = useState("")
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set())
  const [modelId, setModelId] = useState<string>()
  const [startedId, setStartedId] = useState<string>()
  const [busy, setBusy] = useState(false)

  // An earlier failure is not repeated here: reopening the dialog starts a new review.
  const move = moves.views().find(item => item.threadId === chat.id && (item.id === startedId || moveRunning(item.state) || item.state === "uncertain"))
  const blocked = Boolean(move || startedId)
  const others = computers?.filter(computer => computer.id !== sourceId)
  const loadComputers = listComputers

  useEffect(() => {
    let current = true
    void loadComputers().then(rows => {
      if (!current) return
      setComputers(rows)
      const available = rows.filter(computer => computer.id !== sourceId && computer.available)
      if (available.length === 1) setDestination(value => value ?? available[0].id)
    }, cause => { if (current) { setComputers([]); setError(errorText(cause)) } })
    return () => { current = false }
    // The list is read once per opening.
  }, [])
  useEffect(() => {
    setResult(undefined)
    if (!destination || blocked) return
    let current = true
    setError("")
    void moves.review(chat.id, destination).then(next => {
      if (!current) return
      setLeft(new Set())
      setResult(next)
    }, cause => { if (current) setError(errorText(cause)) })
    return () => { current = false }
  }, [destination, attempt, blocked, chat.id])

  const review = result && "review" in result ? result : undefined
  const missing = result && "needsCheckout" in result ? result : undefined
  const selected = review?.review.untracked.filter(file => !left.has(file.path)).map(file => file.path) ?? []
  const size = review ? moveSize(review.review, selected) : 0
  const over = size > moveLimit
  const available = models.filter(model => destination && modelRunsOn(model.id, destination))
  const model = available.find(item => item.id === modelId) ??
    matchingModel(available, models.find(item => item.id === chat.modelId), destination && defaultModel(destination))
  const accounts = [...new Map(available.map(item => [accountOf(item), item])).values()]
  const accountModels = model ? available.filter(item => accountOf(item) === accountOf(model)) : []
  const target = move?.destinationId ?? destination
  const targetName = target ? computerName(target) : ""

  async function perform(action: () => Promise<void>) {
    setBusy(true); setError("")
    try { await action() } catch (cause) { setError(errorText(cause)) } finally { setBusy(false) }
  }
  const start = () => perform(async () => {
    if (!review || !model) return
    // A rejected start needs a fresh review, since the hub uses each review once.
    await moves.start(review.id, model.id, selected)
    setStartedId(review.id)
  })
  const reviewAgain = () => {
    if (move?.state === "failed") void moves.dismiss(move.id).catch(() => { /* The next move replaces it. */ })
    setStartedId(undefined); setError(""); setAttempt(value => value + 1)
  }

  return <Dialog open onOpenChange={open => { if (!open) close() }}>
    <DialogContent className="max-h-[min(85vh,760px)] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-xl" onCloseAutoFocus={event => { event.preventDefault(); restoreFocus() }}>
      <DialogHeader>
        <DialogTitle>Continue on another computer</DialogTitle>
        <DialogDescription>Moves “{chat.title}” with its unpushed commits and uncommitted edits to a new worktree.</DialogDescription>
      </DialogHeader>
      <div className="-mx-4 flex min-h-0 flex-col gap-4 overflow-y-auto px-4 py-1">
        {blocked ? <div role="status" className="flex items-start gap-2 text-sm">
          {(!move || moveRunning(move.state)) && <Spinner className="mt-0.5 shrink-0" />}
          <div className="min-w-0 wrap-anywhere">
            <p>{move ? moveStatus(move, targetName) : "Starting the move…"}</p>
            {move?.state === "uncertain" && <p className="mt-1 text-xs text-muted-foreground">Check reads the receipt on {targetName}. Nothing is sent again.</p>}
            {(!move || moveRunning(move.state)) && <p className="mt-1 text-xs text-muted-foreground">You can close this window. The chat stays on its original computer until the copy is verified.</p>}
          </div>
        </div> : <>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${id}-computer`}>Continue on</Label>
            {others && !others.length ? <p className="text-muted-foreground">No other computer is connected. <Button type="button" size="xs" variant="outline" onClick={onDevices}>Open Devices</Button></p>
              : <Select value={destination ?? ""} disabled={busy || !others} onValueChange={value => { setDestination(value); setModelId(undefined) }}>
                <SelectTrigger id={`${id}-computer`} className="w-full border-border/50"><SelectValue placeholder={others ? "Choose a computer" : "Loading computers…"} /></SelectTrigger>
                <SelectContent>{others?.map(computer => <SelectItem key={computer.id} value={computer.id} disabled={!computer.available}>
                  <DeviceIcon computerId={computer.id} kind={computer.kind === "local" ? "computer" : "server"} />{computer.name}{!computer.available && " · Unavailable"}
                </SelectItem>)}</SelectContent>
              </Select>}
          </div>
          {destination && !result && !error && <p role="status" className="flex items-center gap-2 text-muted-foreground"><Spinner />Comparing the checkouts…</p>}
          {missing && <div className="flex flex-col items-start gap-2">
            <p className="wrap-anywhere">{missing.reason} Set up a checkout there first, then continue.</p>
            <Button type="button" size="sm" variant="outline" onClick={() => onSetup(destination!)}>Set up checkout</Button>
          </div>}
          {review && <>
            <div className="flex flex-col gap-1.5 rounded-lg border border-border/30 p-3">
              <Place computerId={review.source.computerId} name={computerName(review.source.computerId)} directory={review.source.directory} branch={review.source.branch ?? "Detached HEAD"} note="Keeps its files and edits" />
              <Icon icon={ArrowDown02Icon} size={16} className="text-muted-foreground" />
              <Place computerId={review.destination.computerId} name={targetName} directory={`New worktree of ${review.destination.directory}`} branch={review.destination.branch} />
            </div>
            {review.review.refusal ? <p role="alert" className="text-destructive wrap-anywhere">{review.review.refusal}</p> : <>
              <div className="flex flex-col gap-2">
                <Label htmlFor={`${id}-account`}>Account and model</Label>
                {model ? <div className="flex min-w-0 flex-wrap gap-2">
                  <Select value={accountOf(model)} disabled={busy} onValueChange={account => setModelId(matchingModel(available.filter(item => accountOf(item) === account), model)?.id)}>
                    <SelectTrigger id={`${id}-account`} className="max-w-full border-border/50"><SelectValue /></SelectTrigger>
                    <SelectContent>{accounts.map(item => <SelectItem key={accountOf(item)} value={accountOf(item)}>
                      <AgentIcon agent={item.providerKind ?? "codex"} identity={item.agentId ?? item.provider} compact size={16} />{item.provider ?? accountOf(item)}
                    </SelectItem>)}</SelectContent>
                  </Select>
                  <Select value={model.id} disabled={busy} onValueChange={setModelId}>
                    <SelectTrigger aria-label="Model" className="max-w-full border-border/50"><SelectValue /></SelectTrigger>
                    <SelectContent>{accountModels.map(item => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent>
                  </Select>
                </div> : <p className="text-destructive">No signed-in agent is available on {targetName}. Add one in Settings → Agents.</p>}
                <p className="text-xs text-muted-foreground">The next message starts a new session there with this conversation as context.</p>
              </div>
              {review.review.commitCount > 0 && <Section title="Missing commits" detail={review.review.commitCount.toLocaleString()}>
                {review.review.commits.map(commit => <li key={commit.hash} className="flex gap-2 px-2.5 py-1.5"><code className="shrink-0 text-muted-foreground">{commit.hash.slice(0, 7)}</code><span className="min-w-0 truncate" title={commit.subject}>{commit.subject}</span></li>)}
                {review.review.commitCount > review.review.commits.length && <li className="px-2.5 py-1.5 text-muted-foreground">and {(review.review.commitCount - review.review.commits.length).toLocaleString()} more</li>}
              </Section>}
              {review.review.changed.length > 0 && <Section title="Uncommitted edits" detail={review.review.changed.length.toLocaleString()}>
                {review.review.changed.map(file => <li key={file.path} className="flex justify-between gap-3 px-2.5 py-1.5"><span className="min-w-0 wrap-anywhere">{file.path}</span><span className="shrink-0 text-muted-foreground">{status[file.status]}</span></li>)}
              </Section>}
              {review.review.untracked.length > 0 && <Section title="Untracked files" detail={`${selected.length.toLocaleString()} of ${review.review.untracked.length.toLocaleString()}`}
                action={<Button type="button" size="xs" variant="ghost" disabled={busy} onClick={() => setLeft(selected.length ? new Set(review.review.untracked.map(file => file.path)) : new Set())}>{selected.length ? "Select none" : "Select all"}</Button>}>
                {review.review.untracked.map(file => <li key={file.path}><label className="flex items-center gap-2 px-2.5 py-1.5">
                  <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={!left.has(file.path)} disabled={busy} onChange={event => {
                    const include = event.target.checked
                    setLeft(current => { const next = new Set(current); if (include) next.delete(file.path); else next.add(file.path); return next })
                  }} />
                  <span className="min-w-0 flex-1 wrap-anywhere">{file.path}</span><span className="shrink-0 text-muted-foreground tabular-nums">{sizeLabel(file.size)}</span>
                </label></li>)}
              </Section>}
              {!review.review.commitCount && !review.review.changed.length && !review.review.untracked.length &&
                <p className="text-muted-foreground">{targetName} already has this commit and there are no uncommitted edits. Only the chat moves.</p>}
              {review.review.stays.length > 0 && <Section title="Stays behind" detail={count(review.review.stays.length, "file")}>
                {review.review.stays.map(file => <li key={file.path} className="flex justify-between gap-3 px-2.5 py-1.5"><span className="min-w-0 wrap-anywhere">{file.path}</span><span className="shrink-0 text-muted-foreground">{file.reason}</span></li>)}
              </Section>}
              <p className="text-xs text-muted-foreground">Edits arrive uncommitted and unstaged. Ignored files, .env files, credentials, dependencies and agent sessions stay on {computerName(review.source.computerId)}.</p>
              {review.missingEnvironment.length > 0 && <p className="text-xs text-muted-foreground wrap-anywhere">Environment values not set on {targetName}: {review.missingEnvironment.join(", ")}. Values are never copied. Add them there in project settings.</p>}
              {review.otherFolders.length > 0 && <p className="text-xs text-muted-foreground wrap-anywhere">Edits in the project’s other folders also stay there: {review.otherFolders.join(", ")}.</p>}
            </>}
          </>}
        </>}
        {error && <p role="alert" className="text-destructive wrap-anywhere">{error}</p>}
      </div>
      <DialogFooter className="items-center">
        {review && !blocked && !review.review.refusal && <p role={over ? "alert" : undefined} className={`text-xs tabular-nums sm:me-auto ${over ? "text-destructive" : "text-muted-foreground"}`}>
          {sizeLabel(size)} of {sizeLabel(moveLimit)}{over && ". Select fewer files."}
        </p>}
        <Button type="button" variant="outline" onClick={close}>{blocked ? "Close" : "Cancel"}</Button>
        {move?.state === "uncertain" ? <Button type="button" disabled={busy} onClick={() => void perform(() => moves.check(move.id))}>{busy ? "Checking…" : "Check"}</Button>
          : move?.state === "failed" || (!blocked && error && destination) ? <Button type="button" disabled={busy} onClick={reviewAgain}>Review again</Button>
          : !blocked && <Button type="button" disabled={busy || !review || !model || over || Boolean(review.review.refusal)} onClick={() => void start()}>{busy ? "Starting…" : targetName ? `Continue on ${targetName}` : "Continue"}</Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>
}
