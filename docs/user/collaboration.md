# Delegate and review work

Switch agents in the composer when you want to continue the same chat. Choose **Delegate** when you want a separate task with its own chat, status, and execution location. Use **Open side chat** for a separate conversation on the parent’s computer that you drive directly.

## Delegate a task

1. Send a turn in the parent chat to establish its account and checkout.
2. Choose **Delegate**, a computer with a mapped project folder, and an account and model on that computer. Describe the task and its expected result. You can also ask the current agent to delegate through its Helios tools.
3. Use **Open chat** on the task card to follow progress or answer an approval. Use **Stop** to interrupt the child. If it disconnects and its state becomes uncertain, inspect the original run and checkout before choosing **Reconcile**.
4. When the child settles, the result appears on the task card. Helios queues one follow-up on the parent’s original route, behind user follow-ups. If that route is unavailable or the parent was stopped, resume or discard the held follow-up from the card.

Each computer has its own checkout. For remote validation, commit and transfer the exact changes with Git, then verify the revision on the target computer before delegating the test.

## Run independent work

A delegated chat uses the selected checkout by default. Helios serializes conflicting writes. Choose **Use a separate Git worktree** to isolate independent edits. The target checkout must be clean. Helios creates a branch from the target’s current commit and retains the worktree so you can inspect changes and integrate them with Git.

## Recover earlier Team work

**Previous Team work** appears in chats with saved assignments. Copy a held task into a new delegation. Earlier runs keep their original workspace, receipt, captured patch, and review or reconciliation controls. For older patches, **Integrate reviewed changes** still requires the destination to be clean and at the original base.

[Switch agents in the same chat](agents-and-chats.md#switch-agents-in-the-same-chat) · [Work across computers](../device-workspaces.md)
