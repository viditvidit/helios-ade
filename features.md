# Using Helios

Helios lets several coding agents work on one project across your computer and connected Linux machines. A **project** groups checkouts and chats. A **participant** is an agent in a chat with a particular account, model, native session, and working folder. The computer selector tells you which checkout you are inspecting. Managed execution supports Codex, Cursor, and Antigravity. [Glossary](GLOSSARY.md) · [Helios documentation](docs/README.md)

## First session

1. Start the desktop with `npm run tauri dev` after completing the development setup. Tauri starts the local hub. For a separately started hub, open **Settings → Connections** and enter its token. [Setup](README.md#run-helios-locally)
2. In **Settings → Agents**, select the computer and check the accounts Helios detected. Use **Add a separate account** to set up another identity. [Provider setup](docs/user/accounts-and-models.md#connect-the-account-on-the-right-computer)
3. Choose **Open project**, select a folder, and start a chat. Select the account’s model and a mode it offers. Open the workbench to inspect the resulting changes. [Modes and permissions](docs/user/agents-and-chats.md#choose-a-mode)

## Chats, handoffs, and review

| Feature | How to use it | What happens |
| --- | --- | --- |
| Project and chat navigation | Open the project sidebar and choose an active or recent session. Use the session menu to rename, close, or delete it. | Returning to a managed chat resumes the selected participant’s native conversation. The hub stores shared chat state. The desktop keeps drafts and layout preferences locally. |
| Prompt references | Type `@` in the composer and choose a file, folder, or device. | The picker uses the current project and linked computers to help identify the target in the prompt. Use the titlebar computer selector to change execution location. |
| Model and effort | Open the model picker and adjust the reasoning effort slider when available. Type `/fast` to toggle Fast when the selected model offers it. | Effort can carry across models in the same account. Switching accounts clears the previous account’s mode, effort, and Fast overrides. |
| Commands and skills | Type `/` to choose a command or `$` to tag an enabled Codex skill. | The composer supports model, reasoning, Fast, Plan, goal, compact, review, and side-chat commands. Skill discovery uses the selected account and checkout. [Command details](src/features/Conversations/README.md) |
| Side chats | Type `/side` to open a side chat in the workbench. Text after the command fills its draft. | The side chat has its own participant and native session, can retrieve parent context, and follows the parent’s computer. Conflicting workspace writes cannot run concurrently. |
| Plan decisions | Open a proposed plan in the chat and use the available review controls. | Codex **Read-only Plan** enforces read-only access. Native planning uses the provider’s permissions and review flow. |
| Run activity and approvals | Expand **Work details** or individual tool activity. Answer pending questions and respond to approval cards in the chat. | Requests belong to the originating run. Command and file approvals show the requested operation. **Stop** interrupts active work. |
| Account handoff | Choose an account and model in the composer. Use **Add another agent** to name a separate participant explicitly. | Each participant resumes its own session and receives attributed context from the chat, including recent turns and a Git summary. Several participants can share a subscription. |
| Lead and worker assignments | Add a fresh worker participant. In **Team**, choose **Assign task**, select the worker, and describe the deliverable. You can also ask the lead to assign work and inspect status. | The first participant leads the chat. Assignments queue behind an ordinary active turn in that chat. Eligible workers run concurrently in separate worktrees. The hub admits up to three active or uncertain runs and blocks conflicting writes. |
| Peer consultation | Choose **Team → Message peer** and address a question to a participant. | The recipient answers in read-only mode. Its reply enters the shared context. Use an assignment when the deliverable includes code changes. |
| Worker review and integration | Select **Review result** to inspect the captured patch, then **Integrate reviewed changes** to accept it. | Helios applies the patch to the index of the clean destination checkout at the captured base. This can include untracked and binary files. If the base has changed, the worker’s checkout is retained for manual integration. |
| Interrupted work | After a disconnect, reopen the chat and inspect its run status. For an uncertain run, check the native process and working folder before choosing **Reconcile**. | The hub reconnects to the original receipt. Pending work stays blocked until its outcome is resolved, which prevents duplicate dispatch. |

[Conversation controls](src/features/Conversations/README.md) · [Scheduler, approvals, and recovery](hub/README.md#runs-participants-and-recovery)

## Project tools

| Feature | How to use it | What happens |
| --- | --- | --- |
| Files and search | Toggle the workbench, expand folders, or search for a filename or text. Select a result to open the file. | Results come from the selected computer and working folder. File views support syntax highlighting and Markdown previews. |
| Diffs and staging | Open **Changes**, select a changed file, inspect its diff, and use its stage or unstage action. | The changes view distinguishes staged and working-tree edits. Refresh to pick up changes made in the terminal or by another tool. |
| Branches and Git | Use the branch menu to switch, create, rename, or delete a local branch. Stage files, enter a commit message, and use fetch, pull, or push against the checkout’s remote. | Git runs on the computer that owns the checkout. Branch changes pause while a session runs. |
| Terminal | Use the titlebar terminal button or press Control + backtick. Check the computer label and working directory before entering a command. | The shell attaches to the selected workspace. Hiding the dock preserves the shell. Remote terminals can indicate missed output after a disconnect. |
| Browser preview | Open **Preview** and enter the development server URL. On a remote checkout, enter that machine’s loopback URL, such as `http://localhost:3000`. Use **Open in system browser** to inspect it outside Helios. | Helios forwards a remote loopback HTTP(S) address over SSH on demand. A local preview opens directly. For a reusable endpoint on another computer, use a project preview tunnel below. |
| Imported history | Use **Settings → Imports → Import chats** to link readable history to added projects, or select a Codex SSH source to link specific chats. | Verified Codex chats can resume with the original account and checkout. Linked Cursor and Antigravity chats offer **Continue in a new Helios session** when the provider supports history replay. |
| Project defaults | Open the project settings tab and pick a default account and model for each computer. | New sessions use that computer's project default. If it becomes unavailable, choose another model in the composer. |
| Preferences | Open **Settings** to select theme, layout, composer shortcuts, default model, terminal appearance, and browser defaults. Drag pane dividers to resize the workspace. | Presentation preferences live on the desktop. Use **Agents**, **Devices**, and the project settings tab to configure execution. |

[Workbench](src/features/Workbench/README.md) · [Terminal](src/features/Terminal/README.md) · [Linked history](docs/user/agents-and-chats.md#open-linked-history)

## Computers and subscriptions

In **Settings → Devices**, connect a Linux computer or VM using its trusted SSH host or alias. In the settings tab named for your project, choose **Add device** and its destination folder. Helios reuses a matching checkout, clones the origin, or copies an originless project once. Later edits belong to each checkout. Use Git or reviewed worker patches to exchange changes. [Device setup](docs/device-workspaces.md)

Expand a device in **Settings → Devices** to see its active GitHub CLI account. **Sign in to GitHub** shows a one-time code and opens the verification page in your computer’s browser. After authorization, Helios configures GitHub HTTPS credentials on the device.

| To run with | Choose | Where the work happens |
| --- | --- | --- |
| Your local subscription and checkout | **This computer** and a local account | The hub computer holds the provider login and native session. The agent reads and runs commands in the selected checkout, including on follow-ups. |
| The remote computer’s subscription | The named device and its device-owned account | The device holds its own login, native session, and checkout. Device-owned workers can use isolated worktrees. |
| Your local subscription on remote files | **Use local account** in the device’s agent settings, configure its compatible Codex executor, then select that device | The native session and credentials stay on the hub computer. Commands and edits use the remote checkout. Team can prepare isolated contributor worktrees and integrate reviewed changes through the device service. The Codex account and native session stay on the hub. |

Choose **Follow active agent** to inspect a participant’s actual folder, including a worker worktree. Selecting a named computer changes the workbench and the target for the next turn. Earlier runs keep their recorded location. After a device reboot, use **Check connection** or **Retry check** to reconnect to its saved state. [Routing and reconnection](hub/README.md#connected-computers)

## Preview tunnels for cross-device testing

Open **Settings → [project name] → Preview tunnels** after linking the device to this project. Choose the device, the computer running the app, its listening port, and an unused receiving port. Select **Watch app port** before or after starting the development server. Use a server listening on IPv4 loopback or all IPv4 interfaces. The receiving endpoint binds to IPv4 loopback.

| Scenario | Example setup | How to use the result |
| --- | --- | --- |
| Test a remote app from your laptop | Select the VM as **App runs on**, app port `3000`, and laptop port `13000`. Start the app on the VM. | When the panel shows the endpoint, open `http://127.0.0.1:13000` in your laptop’s browser. You can also run a local HTTP client against that address. |
| Have a remote agent test a local app | Select **This computer** as the app source, app port `5173`, and device port `13000`. Start the app locally. | In a chat targeting that device, ask the participant to check `http://127.0.0.1:13000`. Its request reaches the local app. Repeat for each linked device that needs access. |

The watch belongs to the running hub and continues after you leave Settings. It watches the configured port regardless of which terminal or agent launches the app. The endpoint forwards TCP, so use the app’s original protocol and path. Ready means the listener was detected and SSH set up the route. Application health, HTTPS certificate validity, and agent network permissions still depend on your setup.

Use **Stop watching** to release a route. After hub shutdown, enable it again. After SSH failure or a receiving-port conflict, stop the failed watch, fix the connection or choose another receiving port, and enable it again. Local-to-device sharing requires SSH remote Unix-socket forwarding on the device. [Tunnel implementation](hub/previewShares.ts)

## Possible future workflows

| Priority | Proposed Helios workflow | Why add it |
| --- | --- | --- |
| 1 | Select a line in **Review result**, write feedback, and return it to the same worker with the patch revision and line attached. | The worker can act on an exact review comment while the lead keeps the original result available for comparison. |
| 2 | Add Claude Code alongside the current managed providers and expose its supported operations. | This would extend handoff and team workflows to Claude Code while preserving its native sessions. |
| 3 | Select a rendered element in Preview and attach its selector and relevant styles to a participant’s next turn. | This would give a remote agent precise UI feedback from the page the user actually inspected. |
| 4 | Pair a phone to the hub and show pending approvals, questions, and worker results. | Users could unblock running agents while away from the desktop. The existing durable receipts give the mobile response a specific run to address. |
