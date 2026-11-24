export type Participant = { runtimeHostId?: string; id: string; threadId: string; name: string; accountId: string; modelId: string; nativeId?: string }
export type ParticipantInput = { id: string; threadId: string; name: string; modelId: string }
export type ContextPacket = { workspaceKey?: string; branch?: string; text: string; through: number; itemIds: string[]; omitted: number; delivery: "pending" | "acknowledged"; nativeId?: string }
