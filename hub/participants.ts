import { accountDevice } from "../src/shared/devices.ts"
import { randomUUID } from "node:crypto"
import type { Store } from "./store.ts"
import type { Participant, ParticipantInput } from "../src/shared/participants.ts"
import { participantLabel, type ProviderKind } from "../src/shared/runtime.ts"

export class Participants {
  private store: Store
  constructor(store: Store) {
    this.store = store
  }
  list(threadId: string): Participant[] {
    const rows = this.store.db.prepare("SELECT p.*, b.native_id AS bound_native_id, a.kind AS provider_kind FROM participants p LEFT JOIN agent_accounts a ON a.account_id=p.account_id LEFT JOIN orchestration_provider_threads b ON b.participant_id=p.id LEFT JOIN imports i ON i.thread_id=p.thread_id AND i.archive<>'' AND i.native_id=b.native_id WHERE p.thread_id=? ORDER BY i.thread_id IS NULL,p.rowid").all(threadId)
    return rows.map(row => ({
      runtimeHostId: accountDevice(String(row.account_id))?.hostId, id: String(row.id), threadId, name: participantLabel(String(row.name), row.provider_kind as ProviderKind | undefined), accountId: String(row.account_id), modelId: String(row.model_id),
      ...(row.bound_native_id ? { nativeId: String(row.bound_native_id) } : {}),
    }))
  }
  add(input: ParticipantInput) {
    if (!input || typeof input.id !== "string" || !/^[\w-]{1,160}$/.test(input.id) || typeof input.threadId !== "string" || typeof input.name !== "string" || !input.name.trim() || input.name.length > 80 || typeof input.modelId !== "string" || !input.modelId.includes("/")) throw new Error("Enter a participant name and choose a connected model")
    const accountId = input.modelId.split("/")[0]
    const existing = this.store.db.prepare("SELECT * FROM participants WHERE id=?").get(input.id)
    if (existing) {
      const name = this.list(input.threadId).find(member => member.id === input.id)?.name
      if (existing.thread_id !== input.threadId || (existing.name !== input.name.trim() && name !== input.name.trim()) || existing.account_id !== accountId || existing.model_id !== input.modelId) throw new Error("Participant identity was reused")
      return this.list(input.threadId)
    }
    if (this.list(input.threadId).some(member => member.name.toLowerCase() === input.name.trim().toLowerCase())) throw new Error("Choose a unique participant name in this chat")
    this.store.db.prepare("INSERT INTO participants(id,thread_id,name,account_id,model_id) VALUES (?,?,?,?,?)").run(input.id, input.threadId, input.name.trim(), accountId, input.modelId)
    return this.list(input.threadId)
  }
  resolve(threadId: string, id: string | undefined, modelId: string, eligible: (member: Participant) => boolean, preferred: readonly string[], defaultName: string) {
    const members = this.list(threadId)
    const retired = new Set(this.store.db.prepare("SELECT id FROM participants WHERE thread_id=? AND retired=1").all(threadId).map(row => row.id))
    const candidates = members.filter(member => member.accountId === modelId.split("/")[0] && !retired.has(member.id) && eligible(member))
    const member = id ? candidates.find(member => member.id === id) :
      preferred.map(id => candidates.find(member => member.id === id)).find(Boolean) ?? candidates[0]
    if (id && !member) throw new Error("The saved agent session is unavailable for this account and checkout.")
    if (member) return member
    let name = defaultName
    for (let index = 2; members.some(p => p.name.toLowerCase() === name.toLowerCase()); index++) name = `${defaultName} ${index}`
    return this.add({ id: randomUUID(), threadId, name, modelId }).at(-1)!
  }
  bind(id: string, nativeId: string, replaced?: string) {
    const db = this.store.db
    const row = db.prepare(`SELECT p.thread_id,p.account_id,b.native_id FROM participants p
      LEFT JOIN orchestration_provider_threads b ON b.participant_id=p.id WHERE p.id=?`).get(id)
    if (!row || (row.native_id && row.native_id !== nativeId && row.native_id !== replaced)) throw new Error("Participant native identity changed")
    if (row.native_id === nativeId) return
    if (row.native_id) db.prepare("UPDATE orchestration_provider_threads SET native_id=? WHERE participant_id=?").run(nativeId, id)
    else db.prepare("INSERT INTO orchestration_provider_threads VALUES (?,?,?,?)").run(id, row.thread_id, row.account_id, nativeId)
    this.store.orchestration.append(String(row.thread_id), null, "provider.bound", { participantId: id, accountId: row.account_id, nativeId })
  }
  cursor(id: string) { return Number(this.store.db.prepare("SELECT cursor FROM participants WHERE id=?").get(id)?.cursor ?? 0) }
  acknowledge(id: string, through: number, modelId: string) {
    this.store.db.prepare("UPDATE participants SET cursor=MAX(cursor,?),model_id=? WHERE id=?").run(through, modelId, id)
  }
}
