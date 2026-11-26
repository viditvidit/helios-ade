# Delegate and review work

Switch agents in the composer when you want to continue the same chat. Ask the current agent to delegate when a task needs its own chat, status, and execution location. Use `/side` for a separate conversation that you drive directly. Choose its computer in the side chat’s composer dock. Look for the animated Helios mark on a tab to see which side chat is working.

## Delegate a task

1. Choose the agent that will handle the overall request in the composer.
2. Describe what each agent should do. For example, “Update the frontend here and ask Codex on @Linux to review the backend changes.” Use a computer mention to identify the target and name a model or folder if needed. Send delivers the full message to the current agent, which can start the requested review in a linked chat.
3. Select the delegated message beneath the parent’s model details to open the linked chat in the right pane and follow progress or answer an approval. Ask for a specific reasoning effort when the target model supports it. The byline shows the agent, available model and effort, computer, and recorded branch, alongside the task status and elapsed time. Use **Stop** at the right of the agent and computer row to interrupt the child. If it disconnects and its state becomes uncertain, inspect the original run and checkout before choosing **Reconcile**.
4. When the child settles, its additions and deletions appear on the card when available. Open the child chat to read the full request, result, and individual file diffs. The parent’s own file changes appear below its reply. Its collapsed header shows recorded line totals and labels them **partial** if some files lack counts.
5. The parent can use the result in its active turn if both runs can proceed and the result arrives in time. Otherwise Helios resumes on the original route behind user follow-ups and places the answer under the original request. If that route is unavailable or the parent was stopped, resume or discard the held follow-up from the card.

The delegation card says **Agent is asking a question** when the child needs permission or an answer. If its tab is in the background or the sidebar is closed, look above the parent composer for the request. The composer shows its own request first, then the oldest waiting delegation. The request card shows the originating thread and computer in its header. Opening that chat moves the request there and keeps any answers you’ve started.

Each checkout has its own working tree on its registered computer. A reviewer can inspect changes where they were made, including folders on the other computer. For validation that requires the edits to exist in another checkout, transfer the exact changes with Git and verify the revision on that computer.

To check whether two checkouts agree, ask the agent to compare them. It can inspect both and report differences in the same reply.

## Run independent work

A delegated chat uses the selected checkout by default. Helios serializes conflicting writes. Ask the agent to use a separate Git worktree to isolate independent edits. The target checkout must be clean. Helios creates a branch from the target’s current commit and retains the worktree so you can inspect changes and integrate them with Git.

For older Team assignments, see [how to upgrade a legacy workspace](../operations/hub-and-recovery.md#upgrade-a-legacy-workspace).
