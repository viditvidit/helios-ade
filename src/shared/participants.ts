export type Participant = { runtimeHostId?: string; id: string; threadId: string; name: string; accountId: string; modelId: string; nativeId?: string }
export type ParticipantInput = { id: string; threadId: string; name: string; modelId: string }
export type ParticipantAccess = {
  list: (threadId: string) => Promise<Participant[]>
  add: (input: ParticipantInput) => Promise<Participant[]>
}
export type ContextPacket = { text: string; through: number; itemIds: string[]; omitted: number; delivery: "pending" | "acknowledged"; nativeId?: string }
