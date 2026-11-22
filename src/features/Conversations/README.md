# Conversations

[`index.ts`](index.ts) exposes [AssistantWorkspace](AssistantWorkspace.tsx), the chat composer and transcript view. It renders the selected session's turns, submits prompts through the app's callbacks, and shows progress, tool activity, attachments, and proposed plans in context. ACP chats show the provider's advertised modes and commands. Supported `@file:` mentions can carry native attachments. Cursor plan approval and agent questions appear in the chat. Antigravity supports live follow-ups when advertised. A queued follow-up sends after a successful turn and stays queued after Stop. **Edit from here** opens a fresh chat with the retained conversation and the earlier prompt as a draft. The composer’s model picker includes a stepped reasoning effort slider for models that support it. Chats keep the selected effort when switching models. A model that cannot use the saved effort uses its own default until the user chooses a new effort or switches to a compatible model.

Type `/` at the start of the composer to open the selected agent’s commands. Cursor and Antigravity show commands advertised over ACP. Choose one to insert its name, then add any arguments before sending. In Codex, `/fast` toggles Fast when the model offers it and accepts `on` or `off`. A bolt marks the current Fast model in the picker. Codex `/plan` toggles Plan mode or sends the prompt that follows it in Plan mode. Use the model picker to choose a model and adjust reasoning effort.

Choose **Open side chat** in the chat controls to start a side chat in the workbench. The parent draft stays in the parent chat. The side chat has its own native session and transcript, with bounded excerpts and read access to the parent chat. It follows the parent’s selected computer.

`/goal <objective>` starts a persistent Codex goal. Stop pauses the goal and interrupts its active turn. `/compact` compacts the selected participant’s native context. `/review` reviews uncommitted changes, or compares against a base branch if supplied. These commands use local execution or a device-owned account. After using a local account on a remote executor, send a local turn to select the local environment again before running these commands.

Type `$` to tag a Codex skill inside a prompt. Suggestions show the skill name, its publisher namespace when available, and a one-line description. Codex discovers skills from the selected account and checkout. Add a folder with a `SKILL.md` under the repository’s `.agents/skills/` or under `~/.agents/skills/` on the computer that owns the account. Reopen the list to refresh it.

Live turns show the current Codex tool activity or a reasoning summary heading when available. The jump-to-latest control shows unread replies and uses the Helios mark while the turn is active.

Linked local Codex chats offer the original account’s models before the first reply. The reply resumes the original native thread and keeps its earlier messages visible. Local side chats use the same composer in the workbench.

Choose an account and model in the composer. **Delegate** opens a linked child chat on the selected computer. The parent shows its result and whether its continuation is held. Use **Team** to add an isolated worker, assign work, and review results. [Sessions](../Sessions/README.md) owns saved chat state. The [hub](../../../hub/README.md) owns managed runs, approvals, and native agent sessions.

The model picker groups connected accounts by provider. The next turn resumes the selected account’s compatible native session or creates a binding for the current checkout. Composer command feedback uses toasts, and pending approvals remain beside the conversation.

On the hub runner, queued follow-ups survive a reload or restart. A held follow-up can be resumed or discarded from the conversation. Its model, participant, computer, and checkout are recorded when it is queued.
