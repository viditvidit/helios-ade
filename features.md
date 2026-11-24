# Using Helios

Helios lets several coding agents work on one project across your computer and connected Linux machines. A **project** groups checkouts and chats. A **participant** is an agent in a chat with a particular account and native session. The computer selector shows the machine and lists a branch and diff summary per folder. Managed execution supports Codex, Cursor, and Antigravity. [Glossary](GLOSSARY.md) · [Helios documentation](docs/README.md)

## First session

1. Start the desktop with `npm run tauri dev` after completing the development setup. Tauri starts the local hub. For a separately started hub, open **Settings → Connections** and enter its token. [Setup](README.md#run-helios-locally)
2. In **Settings → Agents**, select the computer and check the accounts Helios detected. Use **Add a separate account** to set up another identity or connect an existing local Codex home. [Provider setup](docs/user/accounts-and-models.md#connect-the-account-on-the-right-computer)
3. Choose **Open project**, add folders from this computer or a connected SSH device, and start a chat. If a provider has several accounts, select its badged account icon before choosing a model and mode. Open the workbench to inspect the resulting changes. [Project setup](docs/device-workspaces.md#create-a-project-from-local-or-ssh-folders) · [Modes and permissions](docs/user/agents-and-chats.md#choose-a-mode)

## Chats, handoffs, and review

| Feature | How to use it | What happens |
| --- | --- | --- |
| Chat lifecycle | Use the sidebar chat menu to archive, restore, or delete a chat. Use the clock beside New session to open “Start a temporary chat in” the selected project. | General settings offers 1, 3, or 5 hours from the first send. This desktop removes an expired chat after its runs and delegations settle, including held continuations. |
| Project and chat navigation | Click a project in the sidebar to expand or collapse its chats. Hover a chat for its last model and device, plus feature branches and PR status from that chat and its side chats. Move into the preview to open a PR link, or onto another chat to switch previews immediately. Move away from both the row and preview to close it. PR icons preload for visible chats and refresh while a PR is open. Pin a chat to move it above Projects with its project name underneath. Click the titlebar project name to open its new-session draft. Use the session menu to rename, close, or delete it. | Projects start collapsed. Helios remembers expanded projects and pinned chats on this device. A Helios activity mark replaces the chat timestamp while the chat or one of its side chats is running. Returning to a managed chat resumes the selected participant’s native conversation. |
| New session | Open **New session** or press Command+N on macOS or Control+N elsewhere, and compose a prompt. | The new chat appears in the sidebar and Spotlight after the first send. |
| Markdown and attachments | Type three backticks to open a code block, then paste or type your code. Enter adds a code line. Up on the first line and Down on the last line move back into the prompt. Use **Copy code** on message code blocks. Click a sent image to enlarge it. | The composer keeps the Markdown source and highlights supported languages. Pasting a JSON object or array creates a code block automatically. The selected agent determines image support. |
| Prompt references | Type `@` in the composer and choose a file, folder, or device. | The picker uses the current project and linked computers to help identify the target in the prompt. Use the titlebar computer selector to change execution location. |
| Model and effort | Replies show the model and reasoning level recorded for that turn. The active reasoning level also appears beside the selected model. Open the model picker to adjust it when available. In Codex, type `/fast` to toggle Fast when the model offers it. | Effort can carry across models in the same account. Switching accounts clears the previous account’s mode, effort, and Fast overrides. Switching to a computer without the selected model leaves the composer selectors empty. |
| Commands and skills | Type `/` at the start of the prompt for commands and enabled Codex skills. Type `/` inside a prompt to toggle Codex Fast or Plan, add a Codex skill, or insert an advertised Cursor or Antigravity shortcut. | Cursor and Antigravity show commands advertised over ACP. Antigravity also offers its native `/plan`. Codex commands depend on the selected model and execution route. [Command details](src/features/Conversations/README.md) |
| Queued follow-ups | Send again while a turn is running. Use the edit or delete icon in the row above the composer. | The hub sends queued messages in order on their recorded route. Stopping or failing a turn can hold queued messages for review. |
| Reply changes | Expand the **files changed** card beneath a completed reply. Select a file to read its recorded diff inline. | The summary belongs to that turn and is available in main and side chats. |
| Side chats | Enter `/side` in the parent chat. | The side chat has its own native session and can run alongside its parent on the same checkout. It can retrieve parent context and uses its selected permissions. |
| Plan decisions | Open a proposed plan in the chat and use the available review controls. | Codex **Read-only Plan** enforces read-only access. Native planning uses the provider’s permissions and review flow. |
| Run activity and approvals | Expand **Work details** or individual tool activity. Review one approval or question request at a time in the floating card above the composer. Submitting a response advances to the next request. Use **Continue** to reach the next unanswered question or navigate with the chevrons and Left and Right arrow keys, then send your answers. | Requests belong to the originating run. A question mark shows when the agent needs input. If sending a response fails, the request returns if it is still pending. Native Codex escalations show the requested operation and the decisions offered for it. Supported runtimes also offer Build · Auto-review. Scoped Codex requests show the access you can grant for the current turn. Work details keeps approval decisions and native command output with the reported exit code. Cursor approvals offer **Technical details** for the provider payload. **Stop** interrupts active work. |
| Account handoff | Choose an account and model in the composer. | Codex resumes the same native thread across folders and model changes on the same computer and account. It receives unseen shared messages and workspace changes. |
| Delegated chats | Ask the current agent to delegate part of a message. Use `@` to identify the computer and name the agent or model you want. | The child runs in a linked chat. Use the target checkout or request a worktree. Select the message beneath the parent’s model details to open the child in the right pane. Its byline shows the agent, computer, branch when recorded, status, and elapsed time. Its changed files expand inside the same card. Delegated chats stay out of the sidebar. |
| Earlier Team results | Open **Previous Team work**, select **Review result** to inspect the captured patch, then **Integrate reviewed changes** to accept it. | Helios applies the patch to the index of the clean destination checkout at the captured base. This can include untracked and binary files. If the base has changed, the worker’s checkout is retained for manual integration. |
| Interrupted work | After a disconnect, reopen the chat and inspect its run status. For an uncertain run, check the native process and working folder before choosing **Reconcile**. | The hub reconnects to the original receipt. Pending work stays blocked until its outcome is resolved, which prevents duplicate dispatch. |

[Conversation controls](src/features/Conversations/README.md) · [Scheduler, approvals, and recovery](hub/README.md#runs-participants-and-recovery)

## Project tools

| Feature | How to use it | What happens |
| --- | --- | --- |
| Files and search | Toggle the workbench, expand folders, or search for a filename or text. Select a result to open the file. | Each chat remembers its workbench width and expanded folders. The tree and search span local and SSH folders. Results and tabs keep their original computer and folder. File views support syntax highlighting and Markdown previews. Git status failures appear in Changes, where you can refresh. |
| File and folder mentions | Type `@` to find files and folders on any project computer. Select a folder to tag it, or use its chevron to browse inside it. | Folders appear before files, and each result shows its location. Hidden and ignored entries are omitted. |
| Diffs and staging | Open **Changes** to search all folders on the selected computer. Inspect a file’s diff and stage or unstage it in its repository. | Files move between Staged and Unstaged on click while Git updates in the background. A failed write restores the row and shows an error. Refresh to pick up changes made in the terminal or by another tool. |
| Branches and Git | Open the Git menu and choose a repository when several are available. Switch, create, rename, or delete a local branch there. Stage files, enter a commit message, and use fetch, pull, or push against the checkout’s remote. | The menu preloads branch names for the selected checkout and shows GitHub pull request states when available. Git runs on the computer that owns the checkout. Branch changes pause while a session runs. |
| Terminal | Use the titlebar terminal button or press Control + backtick. In a multi-folder project, use **New terminal tab** to choose the folder and computer for each shell. | Tabs show their computer and working directory. The chat restores its dock, selected tab and live local or SSH shells after you quit and reopen Helios. Closing a tab terminates that terminal and its jobs. With the terminal focused on macOS, Command+K clears the display and Option+Delete removes the previous word. Remote terminals can indicate missed output after a disconnect. |
| Browser preview | Click **+** in the workbench and enter the development server URL. On a remote checkout, enter that machine’s loopback URL, such as `http://localhost:3000`. Use **Open in system browser** to inspect it outside Helios. | Helios forwards a remote loopback HTTP(S) address over SSH on demand. A local preview opens directly. For a reusable endpoint on another computer, use a project preview tunnel below. |
| Imported history | Use **Settings → Imports → Import chats** to link readable history to added projects, or select a Codex SSH source to link specific chats. | Verified Codex chats can resume with the original account and checkout. Linked Cursor and Antigravity chats offer **Continue in a new Helios session** when the provider supports history replay. |
| Project defaults | Open **Settings → Projects**, choose a project, then use **Agents** to set the project’s Codex mode and choose an account and model per computer. | New sessions use that computer's project default. If it becomes unavailable, choose another model in the composer. |
| Preferences | Open **Settings** to select theme, composer shortcuts, terminal appearance, and browser defaults. Drag pane dividers to resize the workspace. | The project sidebar keeps its width when you return from Settings. Use **Agents**, **Devices**, and the project settings tab to configure execution. |
| Agent usage | Open **Settings → Usage** for remaining allowance and reset times. Hover over or focus an account’s device count to see its computers. Use the refresh icon to check usage on demand. | Helios prefetches usage after agent discovery and refreshes the responding account after a completed turn. Codex groups the same account and workspace across computers. Antigravity reports limits by model group. Cursor accounts link to the provider dashboards. |
| Agent-native threads | Enable **Settings → General → Show agent-native threads** to browse linked Codex, Cursor, and Antigravity history. | The toggle defaults to off. Chats with Helios-run turns stay visible. |

[Workbench](src/features/Workbench/README.md) · [Terminal](src/features/Terminal/README.md) · [Linked history](docs/user/agents-and-chats.md#open-linked-history)

## Computers and subscriptions

In **Settings → Devices**, connect a Linux computer or VM using its trusted SSH host or alias. Choose **Open project** from the sidebar or **Add project** in **Settings → Projects**. Use the native picker for local folders, or select a connected device and browse from its home directory or enter a path. Add folders from any combination of computers before saving.

To attach folders later, choose **Add folders** from the project's sidebar menu or its **Computers** settings. The dialog closes when the folders are saved. **Set up a checkout from a local folder** can provision a checkout on a device. Open either computer’s folders in Files and refer to them with `@` in the same prompt. Use the title bar to change the execution computer. [Device setup](docs/device-workspaces.md)

Select a linked folder by itself in **Open project** to work on it as a standalone project. Selecting the same set of registered folders reopens the existing project. [Standalone folder setup](docs/device-workspaces.md#create-a-project-from-local-or-ssh-folders)

Ask the current agent to inspect or edit both folders in one turn. Codex Build uses native tools for reads, edits, and Git across registered folders on its computer. For another computer, Codex can inspect or edit through the project bridge. Run Git mutations in a native turn on that computer. To involve another agent, ask explicitly, for example “Ask Codex to review the frontend and backend changes.” [Delegation](docs/user/collaboration.md)

Open **Settings → Updates** to check each computer for a device runtime update, a compatible device Codex build, or a managed Antigravity release. When terminal jobs or agent runs block an update, save your work and choose **Stop processes and update…** on the device. Review the computer name and confirm. Helios checks again before installing. Uncertain workspace operations require reconciliation. The desktop and bundled hub update through the local build.

Expand a device in **Settings → Devices** to see its active GitHub CLI account. **Sign in to GitHub** shows a one-time code and opens the verification page in your computer’s browser. After authorization, Helios configures GitHub HTTPS credentials on the device.

| To run with | Choose | Where the work happens |
| --- | --- | --- |
| Your local subscription and checkout | **This computer** and a local account | The hub computer holds the provider login and native session. The agent reads and runs commands in the selected checkout, including on follow-ups. |
| The remote computer’s subscription | The named device and its device-owned account | The device holds its own login, native session, and checkout. Device-owned workers can use isolated worktrees. |

Choose **Follow active agent** to send follow-ups to the participant’s computer and inspect its actual folder, including a worker worktree. Selecting a computer uses the chat’s last valid working checkout there, or the project default, for previews, the first terminal, and the next turn. The Git menu has its own repository selection. Earlier runs keep their recorded location. After a device reboot, use **Check connection** or **Retry check** to reconnect to its saved state. [Routing and reconnection](hub/README.md#connected-computers)

## Preview tunnels for cross-device testing

Open **Settings → Projects → Edit → Computers → Preview tunnels** after linking the device to this project. Choose the device, the computer running the app, its listening port, and an unused receiving port. Select **Watch app port** before or after starting the development server. Use a server listening on IPv4 loopback or all IPv4 interfaces. The receiving endpoint binds to IPv4 loopback.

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
