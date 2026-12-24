# Delegate and review work

Switch agents in the composer when you want to continue the same chat. Ask the current agent to delegate when a task needs its own chat, status, and execution location. Use `/side` for a separate conversation that you drive directly. Choose its computer in the side chat’s composer dock. Look for the animated Helios mark on a tab to see which side chat is working.

## Delegate a task

1. Choose the agent that will handle the overall request in the composer.
2. Describe what each agent should do. For example, “Update the frontend here and ask Codex on @Linux to review the backend changes.” Use a computer mention to identify the target and name a model or folder if needed. Send delivers the full message to the current agent, which can start the requested review in a linked chat.
3. Select the delegation card where it appears in the parent’s reply to open the linked chat in the right pane and follow progress or answer an approval. Ask for a specific reasoning effort when the target model supports it. The card shows the task message above the agent, model, effort, computer, and branch. Status, elapsed time, and available line totals appear on the right. Select **Stop** to interrupt the child. If it disconnects and its state becomes uncertain, inspect the original run and checkout before choosing **Reconcile**.
4. Open the child chat to read the full request, result, and recorded file changes, including available line totals and individual diffs. The parent’s own file changes appear below its reply with per-file line counts. Choose **Review** or a filename to open the recorded diff in workbench **Changes**.
5. The parent keeps your request open until every delegated task settles and it has handled the results. Pausing the parent also pauses the agents it delegated to. **Play** resumes the parent, and sending a different message discards the paused work. If the parent fails while a child is running, the chat still shows the outstanding work. The dock shows the model, computer, and truncated task message on one line. While the parent waits, its empty composer shows **Pause** beside the model selector. It interrupts the task shown in the dock and holds its result and queued questions. Use **Play** to resume the parent once the task has settled. Typing a question switches the button to Queue. Helios resumes the original request with your steering before sending the queued questions. Follow-up work for the same child continues in its existing chat. Ask for a lighter or heavier model or another reasoning effort there and the child keeps its chat and worktree. Another agent or account can take over the chat too; it receives a summary of the earlier history. If a delegation was wrong, ask the agent to discard it. The child stops, and its chat and worktree remain for inspection. If that route is unavailable or the parent was stopped, resume or discard the held follow-up from the card.

A question mark on the delegation card means the child needs permission or an answer. If its tab is in the background or the sidebar is closed, look above the parent composer for the request. The composer shows its own request first, then the oldest waiting delegation. The request card shows the originating thread and computer in its header. Opening that chat moves the request there and keeps any answers you’ve started.

Each checkout has its own working tree on its registered computer. A reviewer can inspect changes where they were made, including folders on the other computer. For validation that requires the edits to exist in another checkout, transfer the exact changes with Git and verify the revision on that computer.

To check whether two checkouts agree, ask the agent to compare them. It can inspect both and report differences in the same reply.

## Run independent work

To hand out several tasks, put a command for each in one message, such as `/delegate @model:… the API, and /delegate @model:… the settings page`. The current agent starts them in parallel, writes each agent its own task, and handles the rest of the message itself. To have both work on one task, say so, for example `work on this with /delegate @model:…, I want both of you on it`.

Build delegations use a separate Git worktree by default. Helios creates a branch from the selected checkout's current commit, leaves uncommitted files in the source checkout, and retains the worktree for inspection and Git integration. Ask the agent to use the shared checkout when the task needs those uncommitted files. The parent and its delegated chats can work concurrently; a queued card explains when a checkout operation or conflicting work is blocking it.

For older Team assignments, see [how to upgrade a legacy workspace](../operations/hub-and-recovery.md#upgrade-a-legacy-workspace).
