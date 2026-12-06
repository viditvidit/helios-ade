import type { AcpAccount, AcpAgent } from "./acpAgent.ts"
import { CODEX_VERSION, codexAtLeast, type Codex } from "./codex.ts"
import type { StoredRun } from "./orchestrationStore.ts"
import type { AccountView, ProviderCapabilities, SteerRequest } from "../src/shared/runtime.ts"
import type { Participant } from "../src/shared/participants.ts"
import { isAcp } from "./acpAgent.ts"
import { processTarget } from "./executable.ts"
import { isAcpKind } from "../src/shared/runtime.ts"

type Start = { run: StoredRun; member: Participant; account: AccountView; importedNativeId?: string }

type ProviderRunAdapter = {
  capabilities: ProviderCapabilities
  start: (target: Start) => Promise<void>
  stop: (run: StoredRun) => Promise<void>
  steer?: (run: StoredRun, input: SteerRequest, media?: object[]) => Promise<void>
  verifyInactive: (run: StoredRun) => Promise<string>
}

type RuntimeHooks = {
  startCodex: (target: Start) => Promise<void>
  startAcp: (run: StoredRun, account: AcpAccount) => Promise<void>
  codex: (accountId: string) => Promise<Codex>
  acp: (runId: string) => AcpAgent | undefined
  stopAcp: (run: StoredRun, agent: AcpAgent) => void
}

export function providerRuns(hooks: RuntimeHooks) {
  const codex: ProviderRunAdapter = {
    capabilities: { modes: [], readOnlyPlan: true, nativeChatOperations: true, skills: true, images: true, steer: true },
    start: hooks.startCodex,
    async stop(run) {
      const rpc = await hooks.codex(run.accountId)
      if (run.request.operation?.kind === "goal") {
        await rpc.request("thread/goal/set", { threadId: run.nativeThreadId, origin: "user", status: "paused" })
        if (!run.goalTurnActive) return
      }
      if (!run.nativeTurnId) throw new Error("Turn is still starting; retry Stop shortly")
      await rpc.request("turn/interrupt", { threadId: run.nativeThreadId, turnId: run.nativeTurnId })
    },
    async steer(run, input, media = []) {
      const { nativeThreadId: threadId, nativeTurnId: expectedTurnId } = run
      const rpc = await hooks.codex(run.accountId)
      if (!codexAtLeast(rpc.version, CODEX_VERSION) || !threadId || !expectedTurnId ||
        run.nativeTurnId !== expectedTurnId || run.state !== "running" || run.stopRequested) throw new Error("This turn is not accepting live follow-ups")
      await rpc.request("turn/steer", { threadId, expectedTurnId, clientUserMessageId: input.id, input: [{ type: "text", text: input.prompt }, ...media] })
    },
    async verifyInactive(run) {
      const rpc = await hooks.codex(run.accountId)
      const deadline = Date.now() + 5000
      const state = await rpc.inspect<{ thread: { status: { type: string } } }>("thread/read", { threadId: run.nativeThreadId }, deadline)
      if (!["idle", "notLoaded"].includes(state.thread.status.type)) throw new Error("Native session is still active or unavailable; cannot release it")
      if (run.request.operation?.kind === "goal") {
        const { goal } = await rpc.inspect<{ goal: { status: string } | null }>("thread/goal/get", { threadId: run.nativeThreadId }, deadline)
        if (goal?.status === "active") throw new Error("The native goal is still active. Pause it in Codex before reconciling.")
      }
      return "Native session is inactive. Inspect workspace changes before continuing."
    },
  }
  const acp: ProviderRunAdapter = {
    capabilities: { modes: [] },
    start({ run, account }) {
      if (!isAcp(account)) throw new Error("The selected ACP account is unavailable")
      return hooks.startAcp(run, account)
    },
    async stop(run) {
      const agent = hooks.acp(run.id)
      if (!agent) throw new Error("The ACP agent is unavailable. Reconcile this turn before continuing.")
      hooks.stopAcp(run, agent)
    },
    async verifyInactive(run) {
      if (!run.runtimePid || hooks.acp(run.id)) throw new Error("Cannot verify that the original ACP agent has exited")
      if (process.platform !== "win32") {
        try { process.kill(processTarget(run.runtimePid), 0); throw new Error("The prior ACP process group is still active") }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error }
      }
      return "The agent process exited. Inspect workspace changes before continuing."
    },
  }
  return (provider: StoredRun["turn"]["providerKind"]) => isAcpKind(provider) ? acp : codex
}
