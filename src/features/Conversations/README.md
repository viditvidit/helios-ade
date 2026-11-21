# Conversations

[`index.ts`](index.ts) exposes [AssistantWorkspace](AssistantWorkspace.tsx), the
chat composer and transcript view. It renders the selected session's turns,
submits prompts through the app's callbacks, and shows progress, tool activity,
attachments, and proposed plans in context. ACP chats show the provider's
advertised modes and commands. Supported `@file:` mentions can carry native
attachments. Cursor plan approval and agent questions appear in the chat.
Antigravity supports live follow-ups when advertised. A queued follow-up
sends after a successful turn and stays queued after Stop.
**Edit from here** opens a fresh chat with the retained conversation and the
earlier prompt as a draft.

The participant picker and team panel use the active runner's controls to select
accounts, assign work, and review results. [Sessions](../Sessions/README.md) owns
saved chat state. The [hub](../../../hub/README.md) owns managed runs, approvals,
and native agent sessions.
