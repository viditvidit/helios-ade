# Conversations

[`index.ts`](index.ts) exposes [AssistantWorkspace](AssistantWorkspace.tsx), the
chat composer and transcript view. It renders the selected session's turns,
submits prompts through the app's callbacks, and shows progress, tool activity,
attachments, and proposed plans in context.

Linked local Codex chats offer the original account’s models before the first
reply. The reply resumes the original native thread and keeps its earlier
messages visible. Local side chats use the same composer in the workbench.

The participant picker and team panel use the active runner's controls to select
accounts, assign work, and review results. [Sessions](../Sessions/README.md) owns
saved chat state. The [hub](../../../hub/README.md) owns managed runs, approvals,
and native Codex sessions.
