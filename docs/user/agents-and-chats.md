# Agents, chats, and history

[User guide](README.md)

A Helios chat is the conversation you see. A participant is an agent in that chat with its own account and native session. Each turn records its model and working folder. The native session is the conversation the provider's CLI opens and resumes. One chat can contain several of these sessions.

Use **New session** to start another chat in the same project while an agent is working. Chats on the same computer and checkout see the same files and edits. There is no global cap on concurrent runs; provider and account limits surface as errors in the chat that hits them.

## Follow a turn

A turn starts with one collapsed activity row. Its timer shows **Working for 24s** and updates as the turn runs. Actions such as **Reading InstallationForm.tsx** appear beneath the relevant paragraphs. Expand the header to see the full activity history. Running tasks show the animated Helios mark. Finished tasks show their action icon, such as a pencil for edits or a terminal for commands. Select a task or group to inspect its full paths, commands, and recorded output. After the turn finishes, **Worked for 24s** reopens the same history in main, side, and delegated chats.

An open plan card says **Currently open**. Select it to return to that plan’s tab.

In a Codex prompt, you can type several skill names, such as `/better-colors` and `/better-layout`. Names recognized on the selected account and checkout appear with a purple cube in the sent message.

## Switch agents in the same chat

Open the composer model picker and select a different model or account. The left rail shows connected providers and accounts on the selected computer. The right pane lists models for the chosen account. Codex reuses the most recently used compatible thread for that account and computer, including when the folder or reasoning level changes. Each reply shows the model and effort recorded for that turn.

For example, use Cursor to inspect a UI bug, then choose a Codex model to make the change once Cursor finishes. The first Codex turn opens its own native session and receives relevant excerpts from the chat. Both turns can use the same checkout. If you return to Cursor, Helios resumes its original native session and supplies relevant context from the intervening work.

```mermaid
flowchart LR
    C["One Helios chat"]
    C --> R1["Turn 1 · Cursor"] --> A["Cursor native session"]
    C --> R2["Turn 2 · Codex"] --> B["Codex native session"]
    C --> R3["Turn 3 · Cursor"] --> A
    R1 -. Shared context .-> R2
    R2 -. Shared context .-> R3
```

The handoff contains bounded, attributed excerpts and a summary of Git changes. The agent can request earlier messages or tool output through the context bridge when available. For a precise follow-up, name the relevant decision or file in your prompt.

[Delegation and worktrees](collaboration.md)

### What a selection changes

| You choose | What the next turn does |
| --- | --- |
| Another model under the current participant's account | Uses the selected model in that participant's existing native session. |
| An account already used by another participant | Resumes that participant's native session and includes relevant intervening work. |
| A new account in this chat | Creates a participant and starts its native session when you send. Shared context includes earlier work from the chat. |
| A device with another account | Uses a signed-in account there and the new verified worktree. Earlier turns retain the account and folder recorded at execution. |

For the login example, a good first Codex message is “Apply Cursor's fix to token refresh. Read its diagnosis if you need the trace, then compare it with the current code.” Codex can see working-tree changes when it runs in the same checkout. Selecting another project computer in an idle top-level chat [copies the working checkout’s changes](../device-workspaces.md#continue-a-chat-on-another-computer-with-its-code) into a new worktree there.

## Choose a mode

| Mode or control | Behavior |
| --- | --- |
| **Workspace auto** | Default chat permission for all four agents. Helios saves it with each submission. Codex uses its workspace sandbox and automatic approval review where supported. Cursor uses Agent by default. Antigravity prefers native Auto when available. Claude Code prefers native Auto, then Accept edits. Explicit native modes such as Plan take precedence. Helios answers routine Cursor and Antigravity file requests inside the turn’s registered folders. Work details shows **Allowed once by Workspace auto** for each automatic decision. Commands, unverified paths, and provider-required reviews can still open an approval card. |
| Codex **Read-only Plan** | Uses Helios's read-only sandbox. The agent can inspect the project and propose changes. |
| Codex **Build · Ask** | Runs routine commands and edits natively across the registered folders on the execution computer. Escalations show the choices Codex offers, including session approval or a proposed command prefix when available. For a scoped request, review the paths or network access and choose **Allow for this turn** or **Decline**. |
| Codex **Build · Auto-review** | On supported runtimes, Codex reviews escalation requests. Cross-computer command approvals still go through Helios. |
| Codex **Build · Auto (sandboxed)** | Allows workspace edits. Actions requiring escalation are denied without an approval prompt. |
| Codex **Build · Full access** | Runs with the agent account's file and network access without the workspace sandbox. |
| Cursor, Antigravity, and Claude Code native modes | Use the modes and permissions advertised by the connected CLI. Helios treats them as write-capable for checkout operations, including modes labeled Plan or Ask. |
| **Reasoning effort** and **Fast** | Appear when supported by the selected model. |

Cursor and Antigravity show provider-supplied labels such as **Plan · Native** when those modes are advertised. When a plan needs a decision, choose **Approve**, **Decline**, or **Cancel** beneath the preview. In Cursor, **Approve** switches the chat to **Agent** and starts implementation as soon as the planning prompt finishes. The same account, computer, and chat carry the work forward. In Codex, **Approve** starts implementation, **Decline** opens a field for requested changes, and **Cancel** dismisses the decision. Composer command feedback appears inline. Pending requests remain in the conversation.

Type `@` to find project files, folders, and other computers. Type `/` at the start of the prompt for commands and enabled skills. In **Apps → Skills**, use **Add & enable** for a new repository or turn on a downloaded plugin for the displayed project. Reopen `/` to see its skills with any agent. Type `/` inside a prompt to toggle Codex Fast or Plan when available, add a Codex skill, or choose an advertised Cursor or Antigravity shortcut. Enter `/side` to start a side chat. Commands and file attachments depend on the agent and route. [Composer reference](../../src/features/Conversations/README.md)

**New session** opens a local draft. The chat appears in the sidebar when you send the first message. You can type and paste Markdown, or use **Attach files** to choose files. Paste and drop accept the same supported files. Click images and text attachments in the conversation to open them. Images require support from the selected agent.

An agent can also attach images and videos to its reply. Ask it to include test screenshots or a recording as evidence. Click an image to enlarge it, choose **Play** to watch and seek through a video, or save either to Downloads. They stay available after the agent's worktree is removed or its computer disconnects.

## Reference another chat

Type `@`, choose **Chats**, and enter part of the title. The current project appears first. Use the project and parent titles to distinguish similar results. For example, mention a Cursor investigation from a Codex chat and ask which files the investigation identified. Click the chip in a sent message to open the source.

The agent can read the referenced conversation a page at a time on local or SSH runs. A queued message, retry, or resumed response carries its references. Accepted steering can add a reference to work already underway. If the source was removed or its native history is unavailable, the reader reports the gap.

## Send a follow-up while work runs

While a response runs, typing a sendable follow-up replaces Pause with the follow-up action. Clear the draft to bring back Pause and interrupt the response. With an empty composer, select the play icon to continue beneath the original prompt. If the turn stopped before reaching the agent, Play sends the original message and attachments. Type a follow-up to bring back the send arrow.

In **Settings → General → Follow-ups during a run**, choose **Queue** (the default) or **Steer**. While the agent works, Enter and the send button use that choice. Command+Enter on macOS or Ctrl+Enter elsewhere uses the opposite choice. A steer appears as a user message bubble where you sent it. The agent continues beneath it in the same turn. Its replies and any delegation cards appear in order beneath the steer. While the agent waits on a delegated task, the composer shows its model, computer, and message. Open the row to see the child chat, or type a question to queue it. Helios continues your original request when the result arrives. To interrupt the displayed task, use **Pause** in the empty parent composer. Once the task settles, **Play** lets the parent continue with its result. When the turn cannot accept steering, the primary action queues the message. An explicit steering shortcut keeps the draft and shows an explanation if steering is unavailable.

You can change mode, permissions, model, or effort while the agent works. **Queue** saves your choices with the message. **Steer** sends the message to the agent already responding, using that turn’s settings.

Queued follow-ups appear as one-line previews in the computer and branch dock. Choose **Steer** beside a queued message to send it to the active turn immediately. This action appears for text the running agent can accept on the saved route. The message leaves the queue and appears in the transcript. Other messages keep their queue order, and your composer draft stays in place. Select **Edit** to pull a message out of the queue and back into an empty composer. Select **Delete** to remove it. The hub sends messages still in the queue in order after the parent has handled its delegated results, using the settings, account, computer, and checkout selected when each message was queued, even if you reload the desktop.

For example, while an agent repairs login, queue “Summarize the files you changed and any remaining edge cases.” If you choose **Stop**, the follow-up becomes **Held**. Use **Resume** when you are ready to send it to its saved target, or use the delete icon to remove it. Failure also holds the follow-up. If the connection drops during a device turn, reconnect without resending. The queue waits for confirmation of the original outcome before continuing. A model selected later in the composer does not change a queued message's target. [Run recovery](../operations/hub-and-recovery.md#recover-a-run)

## Edit a sent message

In an idle managed chat, hover over a sent message or focus its actions. Choose **Retry message** (the circular arrow) to resend the original prompt and attachments. To change the wording first, choose the pencil, edit the text in the bubble, and choose **Save and resend**. Both actions replace the visible conversation from that message onward and keep the earlier messages. The selected agent starts a fresh native session with the earlier messages as context. Files and Git state stay as they are.

For example, you can try a new prompt after a design discussion while keeping the original implementation chat. The two chats still use the same project checkout when you run both there. Any edits already on disk are visible to the new chat. Inspect **Changes** first if the original turn modified files.

## Open linked history

Open the project first, then choose **Settings → Imports**, pick an agent, and **Add** the chats you want (or **Add all project chats**). Added chats wait in a list below on the same page, where you can read them with **View** and then **Import** them into the sidebar to continue them. Chats with Helios-run turns stay visible. For a Codex history source on SSH, you can also choose the source explicitly and link specific chats.

| Source | What you can do |
| --- | --- |
| Managed Helios chat | Select an account and model to resume its compatible native session. |
| Linked Codex chat | Read the original transcript. Reply as the original account when Helios can verify its session, account home, and checkout. |
| Linked Cursor, Claude Code, or Antigravity chat | Read text replay when the CLI advertises both session listing and transcript loading. Reply as the original account: the first send resumes its native session. |

If the device or account is unavailable, the link stays associated with its original source. Some linked transcripts can show their last cached copy. Native tool results or attachments may be missing from ACP history. [Discovery and replay implementation](../../hub/providerHistory.ts)

For example, open a project whose local folder you previously used in Cursor, then pick that agent in Imports and add the chat. If the installed CLI can list and replay that session, import it from the Added list, open it in the sidebar, and send a message to continue the same native session.

Next, [delegate work or ask a read-only peer](collaboration.md).
