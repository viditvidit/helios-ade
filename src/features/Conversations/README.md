# Conversations

[`index.ts`](index.ts) exposes [AssistantWorkspace](AssistantWorkspace.tsx), the
chat composer and transcript view. It renders the selected session's turns,
submits prompts through the app's callbacks, and shows progress, tool activity,
attachments, and proposed plans in context.
Live turns show the current Codex tool activity or a reasoning summary heading
when available. The jump-to-latest control shows unread replies and uses the
Helios mark while the turn is active.

Linked local Codex chats offer the original account’s models before the first
reply. The reply resumes the original native thread and keeps its earlier
messages visible. Local side chats use the same composer in the workbench.

Use **Add another agent** to choose an account and model. The composer shows an
agent picker when there are multiple choices for the next message. Use **Team**
to assign work and review results. [Sessions](../Sessions/README.md) owns
saved chat state. The [hub](../../../hub/README.md) owns managed runs, approvals,
and native Codex sessions.
