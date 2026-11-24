# Delegate and review work

Switch agents in the composer when you want to continue the same chat. Ask the current agent to delegate when a task needs its own chat, status, and execution location. Use `/side` for a separate conversation on the parent’s computer that you drive directly.

## Delegate a task

1. Choose the agent that will handle the overall request in the composer.
2. Describe what each agent should do. For example, “Update the frontend here and ask Codex on @Linux to review the backend changes.” Use a computer mention to identify the target and name a model or folder if needed. Send delivers the full message to the current agent, which can start the requested review in a linked chat.
3. Use **Open chat** on the task card to follow progress or answer an approval. Use **Stop** to interrupt the child. If it disconnects and its state becomes uncertain, inspect the original run and checkout before choosing **Reconcile**.
4. When the child settles, the result appears on the task card. Helios queues one follow-up on the parent’s original route, behind user follow-ups. If that route is unavailable or the parent was stopped, resume or discard the held follow-up from the card.

Each checkout has its own working tree on its registered computer. A reviewer can inspect changes where they were made, including folders on the other computer. For validation that requires the edits to exist in another checkout, transfer the exact changes with Git and verify the revision on that computer.

## Run independent work

A delegated chat uses the selected checkout by default. Helios serializes conflicting writes. Ask the agent to use a separate Git worktree to isolate independent edits. The target checkout must be clean. Helios creates a branch from the target’s current commit and retains the worktree so you can inspect changes and integrate them with Git.

## Recover earlier Team work

**Previous Team work** appears in chats with saved assignments. Copy a held task into a new delegation. Earlier runs keep their original workspace, receipt, captured patch, and review or reconciliation controls. For older patches, **Integrate reviewed changes** still requires the destination to be clean and at the original base.

[Switch agents in the same chat](agents-and-chats.md#switch-agents-in-the-same-chat) · [Work across computers](../device-workspaces.md)
