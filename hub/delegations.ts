import { createHash } from "node:crypto"
import { realpathSync } from "node:fs"
import { join } from "node:path"
import { accountDevice, modelRunsOn } from "../src/shared/devices.ts"
import { activeRun, delegationHoldsChat, type RunRequest } from "../src/shared/runtime.ts"
import { delegationContinuationId, type DelegationAction, type DelegationInput, type DelegationView } from "../src/shared/delegation.ts"
import { AdmissionBusyError } from "./queuedRuns.ts"
import { overlappingDirectories } from "./projectCommandRunner.ts"
import { prepareWorkspace } from "./gitWorktree.ts"
import type { Runtime } from "./runtime.ts"
import type { Store } from "./store.ts"

type Delegation = DelegationView & {
  digest: string
  parent: RunRequest
  parentDirectory: string
  target: RunRequest
  checkout: string
  projectFolder?: string
  inlineResult?: true
  resumeApproved?: boolean
}

const continuationPrompt = "Finish the original request using the delegated result. Provide one concise answer to that request. Stay within the user’s original scope. If the request was to check whether checkouts agree, report what matches and what differs without making changes."

export class Delegations {
  private ticking = false
  private store: Store
  private runtime: Runtime
  private directory: string

  constructor(store: Store, runtime: Runtime, directory: string) {
    this.store = store
    this.runtime = runtime
    this.directory = directory
    store.db.exec(`CREATE TABLE IF NOT EXISTS delegations(
      id TEXT PRIMARY KEY, child_id TEXT NOT NULL UNIQUE, parent_thread_id TEXT NOT NULL, data TEXT NOT NULL)`)
    const priorBusy = store.threadBusy
    store.threadBusy = id => priorBusy(id) || this.rows(id).some(delegationHoldsChat)
    store.retainChild = id => Boolean(store.db.prepare("SELECT 1 FROM delegations WHERE child_id=?").get(id))
    runtime.delegatedWorkspace = id => {
      const task = this.child(id)
      return task ? { computerId: task.computerId, directory: task.directory, firstRunId: task.target.id } : undefined
    }
    runtime.delegationPreparation = (directory, computerId) => {
      const task = this.rows().find(task => task.checkout === directory && task.computerId === computerId &&
        task.worktree && (task.state === "preparing" || (task.state === "uncertain" && !this.runtime.recordedRun(task.target.id))))
      return task?.state === "preparing" || task?.state === "uncertain" ? task.state : undefined
    }
    runtime.context.delegatedParent = id => this.child(id)?.parentThreadId
    runtime.delegationEvidence = id => this.rows().find(task => task.parent.id === id)?.result
    runtime.processDelegations = () => void this.tick()
    for (const task of this.rows()) {
      if (task.state === "preparing") {
        task.state = "uncertain"
        task.error = "Inspect the retained worktree and reconcile before continuing. Preparation was not repeated."
        this.save(task)
      } else if (task.result !== undefined && task.finishedAt === undefined) {
        const event = store.db.prepare(`SELECT created_at FROM orchestration_events WHERE run_id=? AND
          event_type='run.projected' AND json_extract(payload,'$.state.status')=? ORDER BY sequence LIMIT 1`).get(task.id, task.state)
        if (event) {
          task.finishedAt = Number(event.created_at)
          this.save(task)
        }
      }
    }
  }

  private rows(threadId?: string): Delegation[] {
    return this.store.db.prepare("SELECT data FROM delegations WHERE (? IS NULL OR parent_thread_id=?) ORDER BY rowid")
      .all(threadId ?? null, threadId ?? null).map(row => JSON.parse(String(row.data)) as Delegation)
  }

  private child(threadId: string): Delegation | undefined {
    const row = this.store.db.prepare("SELECT data FROM delegations WHERE child_id=?").get(threadId)
    return row ? JSON.parse(String(row.data)) : undefined
  }

  private save(task: Delegation) {
    this.store.db.prepare("UPDATE delegations SET data=? WHERE id=?").run(JSON.stringify(task), task.id)
  }

  private view(task: Delegation): DelegationView {
    const { digest: _digest, parent: _parent, parentDirectory: _parentDirectory, target, checkout: _checkout, inlineResult: _inlineResult, resumeApproved: _resumeApproved, ...view } = task
    return { ...view, prompt: target.prompt }
  }

  list(threadId?: string) {
    return this.rows(threadId).filter(task => this.store.db.prepare("SELECT 1 FROM threads WHERE id=?").get(task.parentThreadId))
      .map(task => this.view(task))
  }

  tool(input: DelegationInput, callerId: string) {
    const view = this.start(input, callerId)
    const task = this.child(view.child.id)!
    const parent = this.runtime.recordedRun(callerId)!
    if (task.result !== undefined) {
      if (task.continuation === "ready" && !task.inlineResult) {
        task.inlineResult = true
        this.save(task)
      }
      return this.view(task)
    }
    const sameComputer = task.computerId === (parent.hostId ?? "local")
    const roots = parent.workspaceRoots ?? [task.parentDirectory]
    const canWait = !sameComputer || roots.every(root => !overlappingDirectories(root, task.checkout))
    return { ...view, waitForResult: canWait }
  }

  start(input: DelegationInput, callerId?: string) {
    if (typeof input.id !== "string" || !/^[\w-]{1,100}$/.test(input.id) || typeof input.threadId !== "string" ||
      typeof input.prompt !== "string" || !input.prompt.trim() || input.prompt.length > 100_000 ||
      (input.computerId !== undefined && (typeof input.computerId !== "string" || !/^[\w-]{1,100}$/.test(input.computerId))) ||
      (input.projectFolder !== undefined && (typeof input.projectFolder !== "string" || !input.projectFolder.startsWith("/"))) ||
      (input.modelId !== undefined && typeof input.modelId !== "string") ||
      (input.reasoningEffort !== undefined && (typeof input.reasoningEffort !== "string" || !input.reasoningEffort.trim())) ||
      (input.mode !== undefined && input.mode !== "plan" && input.mode !== "build") ||
      (input.mode === "plan" && input.worktree) ||
      (input.worktree !== undefined && typeof input.worktree !== "boolean")) throw new Error("Enter a task and choose a valid execution target")
    const thread = this.store.db.prepare("SELECT p.id, p.directory FROM threads t JOIN projects p ON p.id=t.project_id WHERE t.id=?").get(input.threadId)
    if (!thread || this.child(input.threadId)) throw new Error("Delegate from a saved parent chat")
    const values = [input.threadId, input.prompt.trim(), input.computerId, input.modelId, Boolean(input.worktree), callerId]
    if (input.projectFolder !== undefined || input.mode !== undefined || input.reasoningEffort !== undefined) values.push(input.projectFolder, input.mode)
    if (input.reasoningEffort !== undefined) values.push(input.reasoningEffort)
    const digest = JSON.stringify(values)
    const childId = "delegate-" + createHash("sha256").update(input.threadId + ":" + input.id).digest("hex").slice(0, 40)
    const existing = this.child(childId)
    if (existing) {
      if (existing.digest !== digest) throw new Error("Delegation identity reused")
      return this.view(existing)
    }
    const parent = callerId ? this.runtime.recordedRun(callerId) : this.runtime.view().runs
      .filter(run => run.threadId === input.threadId && !run.assignmentId).reverse()
      .map(run => this.runtime.recordedRun(run.id)).find(run => run?.dispatched)
    if (!parent || (callerId && parent.state !== "running") || parent.threadId !== input.threadId || parent.assignmentId || !parent.participantId ||
      (parent.hostId && !parent.runtimeHostId)) throw new Error("Send a turn in the parent chat on a supported route before delegating")
    const computerId = input.computerId ?? parent.runtimeHostId ?? "local"
    const modelId = input.modelId ?? parent.request.modelId
    if (!modelRunsOn(modelId, computerId) || !modelId.split("/")[1]) throw new Error("Select an account and model on the target computer")
    const accountId = modelId.split("/")[0]
    const account = [...this.runtime.accounts(), ...(this.runtime.devices?.accounts() ?? [])].find(account => account.id === accountId)
    if (!account) {
      throw new Error("The selected account is unavailable")
    }
    const model = this.runtime.catalogModels.find(entry => entry.id === modelId)
    if (input.reasoningEffort && model && !model.reasoningEfforts?.includes(input.reasoningEffort) && input.reasoningEffort !== model.defaultReasoningEffort) {
      throw new Error("Choose a supported reasoning effort for the delegated model")
    }
    const reasoningEffort = input.reasoningEffort ?? (modelId === parent.request.modelId ? parent.turn.reasoningEffort : undefined) ?? model?.defaultReasoningEffort
    const mode = input.mode ?? "build"
    if (mode === "plan" && account.providerKind && account.providerKind !== "codex") throw new Error("Choose an account that supports read-only review")
    const projectDirectory = String(thread.directory)
    const checkout = this.checkout(input.threadId, computerId, input.projectFolder)
    const child = { id: childId, title: input.prompt.trim().replace(/\s+/g, " ").slice(0, 80), modelId, mode, reasoningEffort, turns: [], files: [], updatedAt: Date.now() }
    const task: Delegation = {
      id: childId, digest, parentThreadId: input.threadId, parentRunId: parent.id,
      parent: { ...parent.request, replacesTurnId: undefined, id: delegationContinuationId(childId), participantId: parent.participantId, computerId: parent.runtimeHostId ?? "local", operation: undefined },
      parentDirectory: parent.executionDirectory ?? realpathSync(parent.request.directory),
      child, projectDirectory, computerId, checkout, projectFolder: input.projectFolder, directory: checkout, worktree: Boolean(input.worktree), state: "queued",
      target: { id: childId, threadId: childId, computerId, projectFolder: input.projectFolder, directory: projectDirectory, modelId, reasoningEffort, prompt: input.prompt.trim(), mode },
    }
    this.store.db.exec("BEGIN IMMEDIATE")
    try {
      this.store.writeThread(child, String(thread.id))
      this.store.db.prepare("INSERT INTO delegations VALUES (?,?,?,?)").run(task.id, child.id, input.threadId, JSON.stringify(task))
      this.store.db.exec("COMMIT")
    } catch (error) { this.store.db.exec("ROLLBACK"); throw error }
    return this.view(task)
  }

  private checkout(threadId: string, computerId: string, folder?: string) {
    if (computerId === "local") return realpathSync(this.store.threadFolder(threadId, "local", folder))
    const device = this.runtime.devices?.connection(computerId)
    if (device?.status !== "connected") throw new Error("The selected computer is unavailable")
    this.runtime.devices!.requireCurrentCatalog(computerId)
    return this.runtime.devices!.location(threadId, computerId, folder).directory
  }

  private finish(task: Delegation, result: string) {
    task.finishedAt = Date.now()
    task.result = result
    const parent = this.runtime.recordedRun(task.parentRunId)
    task.continuation = parent?.stopRequested || (parent && !activeRun(parent.state) && parent.state !== "completed") ? "held" : "ready"
    if (task.continuation === "held") task.continuationError = "The originating turn did not complete."
    this.save(task)
  }

  private async startChild(task: Delegation) {
    try {
      if (this.checkout(task.parentThreadId, task.computerId, task.projectFolder) !== task.checkout) throw new Error("The target checkout changed")
      if (task.worktree && task.directory === task.checkout) {
        const host = task.computerId === "local" ? undefined : task.computerId
        if (this.runtime.workspaceActive(task.checkout, false, host)) return
        task.state = "preparing"
        this.save(task)
        const result = host
          ? await this.runtime.devices!.call<{ workspace: string; base: string }>(host, "/device/workspace",
            { command: "prepare", id: task.child.id, directory: task.checkout, workerId: task.child.id, worktreeBranch: true })
          : await prepareWorkspace(task.checkout, join(this.directory, "contributors"), task.child.id, true)
        task.directory = result.workspace
        task.base = result.base
        task.state = "queued"
        this.save(task)
      }
      this.runtime.start(task.target, { parentRunId: task.parentRunId })
    } catch (error) {
      if (error instanceof AdmissionBusyError) return
      task.error = error instanceof Error ? error.message : String(error)
      if (task.state === "preparing") {
        task.state = "uncertain"
        this.save(task)
      } else {
        task.state = "failed"
        this.finish(task, task.error)
      }
    }
  }

  private continueParent(task: Delegation) {
    const parent = this.runtime.recordedRun(task.parentRunId)
    if (parent && ["running", "starting"].includes(parent.state)) return
    if (task.inlineResult && parent?.state === "completed" && !parent.stopRequested && !task.resumeApproved) {
      task.continuation = "sent"
      this.save(task)
      return
    }
    const view = this.runtime.view()
    if (view.runs.some(run => run.threadId === task.parentThreadId && ["starting", "running"].includes(run.state)) ||
      view.queued?.some(run => run.threadId === task.parentThreadId && run.state !== "held")) return
    try {
      if (parent?.state === "uncertain") throw new Error("Reconcile the originating turn first")
      if ((!parent || parent.stopRequested || parent.state !== "completed") && !task.resumeApproved) throw new Error("The originating turn did not complete")
      const { computerId } = task.parent
      if (this.checkout(task.parentThreadId, computerId!, task.parent.projectFolder) !== task.parentDirectory) throw new Error("The parent checkout changed")
      this.runtime.start({ ...task.parent, prompt: continuationPrompt, attachments: undefined }, { continuationOf: task.parentRunId })
      task.continuation = "sent"
      task.continuationError = undefined
      this.save(task)
    } catch (error) {
      if (error instanceof AdmissionBusyError) return
      task.continuation = "held"
      task.continuationError = error instanceof Error ? error.message : String(error)
      this.save(task)
    }
  }

  private async tick() {
    if (this.ticking) return
    this.ticking = true
    try {
      for (const task of this.rows()) {
        if (!this.store.db.prepare("SELECT 1 FROM threads WHERE id=?").get(task.parentThreadId)) continue
        if (this.runtime.recordedRun(task.parent.id)) {
          if (task.continuation === "ready") {
            task.continuation = "sent"
            this.save(task)
          }
          continue
        }
        if (task.continuation === "ready") this.continueParent(task)
        if (task.result !== undefined || task.state === "preparing") continue
        const run = this.runtime.recordedRun(task.target.id)
        if (!run) {
          if (task.state === "queued") await this.startChild(task)
          continue
        }
        if (activeRun(run.state)) {
          if (task.state !== run.state) {
            task.state = run.state
            this.save(task)
          }
          continue
        }
        task.state = run.state
        const answer = run.turn.parts.flatMap(part => part.type === "text" && (!part.phase || part.phase === "commentary") ? [part.text] : []).join("\n").slice(-12_000)
        this.finish(task, [run.turn.error, answer].filter(Boolean).join("\n") || `The delegated turn ended with status ${run.state}.`)
      }
    } catch (error) { process.stderr.write(`Helios could not process delegated chats: ${String(error)}\n`) }
    finally { this.ticking = false }
  }

  async action(id: string, action: DelegationAction) {
    const task = this.rows().find(task => task.id === id)
    if (!task) throw new Error("Delegation unavailable")
    if (action === "stop") {
      const run = this.runtime.recordedRun(task.target.id)
      if (run && activeRun(run.state)) await this.runtime.stop(task.child.id, task.target.id)
      else if (!run && task.state === "queued") {
        task.state = "interrupted"
        this.finish(task, "The delegated task was stopped before launch.")
      } else throw new Error("The task cannot be stopped in its current state")
    } else if (action === "reconcile") {
      const run = this.runtime.recordedRun(task.target.id)
      if (run?.state === "uncertain") await this.runtime.reconcile(task.target.id)
      else if (!run && task.state === "uncertain") {
        if (task.computerId !== "local") await this.runtime.devices!.call(task.computerId, "/device/workspace",
          { command: "reconcile", id: task.child.id, directory: task.checkout })
        task.state = "failed"
        this.finish(task, "Worktree preparation was interrupted. The retained files are available for inspection.")
      } else throw new Error("Only uncertain work needs reconciliation")
    } else if (action === "resume" || action === "discard") {
      if (task.continuation !== "held") throw new Error("Only a held continuation can be changed")
      task.continuation = action === "resume" ? "ready" : "discarded"
      task.continuationError = undefined
      task.resumeApproved = action === "resume"
      this.save(task)
    } else throw new Error("Unknown delegation action")
    return this.view(task)
  }
}
