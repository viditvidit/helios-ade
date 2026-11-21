# Conversations

[`index.ts`](index.ts) exposes [AssistantWorkspace](AssistantWorkspace.tsx), the
chat composer and transcript view. It renders the selected session's turns,
submits prompts through the app's callbacks, and shows progress, tool activity,
attachments, and proposed plans in context.

The participant picker and team panel use the active runner's controls to select
accounts, assign work, and review results. [Sessions](../Sessions/README.md) owns
saved chat state. The [hub](../../../hub/README.md) owns managed runs, approvals,
and native Codex sessions.
