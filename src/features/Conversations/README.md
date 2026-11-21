# Conversations

[`index.ts`](index.ts) exposes [AssistantWorkspace](AssistantWorkspace.tsx), the chat composer and transcript view. It renders the selected session's turns, submits prompts through the app's callbacks, and shows progress, tool activity, attachments, and proposed plans in context. ACP chats show the provider's advertised modes and commands. Supported `@file:` mentions can carry native attachments. Cursor plan approval and agent questions appear in the chat. Antigravity supports live follow-ups when advertised. A queued follow-up sends after a successful turn and stays queued after Stop. **Edit from here** opens a fresh chat with the retained conversation and the earlier prompt as a draft. The composer’s model picker includes a stepped reasoning effort slider for models that support it. Chats keep the selected effort when switching models. A model that cannot use the saved effort uses its own default until the user chooses a new effort or switches to a compatible model.

Type `/` at the start of the composer to open commands. `/model` opens the picker and `/reasoning` focuses the effort slider. `/fast` toggles Fast for the chat when the model offers it, and accepts `on` or `off`. A bolt marks the current Fast model in the picker. `/plan` toggles Plan mode or sends the prompt that follows it in Plan mode.

`/side` opens a side chat in the workbench. Text after the command prefills the side chat’s composer. The side chat has its own native session and transcript, with bounded excerpts and read access to the parent chat. It follows the parent’s selected computer and provides the same Plan and Build controls.

`/goal <objective>` starts a persistent Codex goal. Stop pauses the goal and interrupts its active turn. `/compact` compacts the selected participant’s native context. `/review` reviews uncommitted changes, or compares against a base branch if supplied. These commands use local execution or a device-owned account. After using a local account on a remote executor, send a local turn to select the local environment again before running these commands.

Type `$` to tag a skill inside a prompt. Enabled skills also appear after `/`. Suggestions show the skill name, its publisher namespace when available, and a one-line description. Codex discovers skills from the selected account and checkout. Add a folder with a `SKILL.md` under the repository’s `.agents/skills/` or under `~/.agents/skills/` on the computer that owns the account. Reopen the list to refresh it.

Live turns show the current Codex tool activity or a reasoning summary heading when available. The jump-to-latest control shows unread replies and uses the Helios mark while the turn is active.

Linked local Codex chats offer the original account’s models before the first reply. The reply resumes the original native thread and keeps its earlier messages visible. Local side chats use the same composer in the workbench.

Use **Add another agent** to choose an account and model. The composer shows an agent picker when there are multiple choices for the next message. Use **Team** to assign work and review results. [Sessions](../Sessions/README.md) owns saved chat state. The [hub](../../../hub/README.md) owns managed runs, approvals, and native agent sessions.

The model picker groups connected accounts by provider. Selecting a model from another account either selects its participant or binds one on the next turn. Prior native sessions remain attached to their participants. Composer command feedback uses toasts, and pending approvals remain beside the conversation.

On the hub runner, queued follow-ups survive a reload or restart. A held follow-up can be resumed or discarded from the conversation. Its model, participant, computer, and checkout are recorded when it is queued.
