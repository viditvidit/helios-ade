# One project on multiple computers

Helios keeps one logical project and shared chat in the hub. A project can start from a local or SSH folder and group other folders across connected computers and repositories. A device-owned account keeps its credentials and native agent sessions on that device.

| Computer | Example checkout | Account |
| --- | --- | --- |
| Your Mac | `/Users/you/Dev/my-app` | Your local Codex login |
| Linux development machine | `/home/you/projects/my-app` | That machine's Codex login |
| Linux build machine | `/srv/projects/my-app` | That machine's Codex login |

Use folders from the same repository to share changes through Git. You can also attach separate repositories, such as a local frontend and a remote backend. Helios can set up a device checkout from any registered local folder. Later edits stay in each checkout. Use Git to share committed work, or review and integrate a worker's captured changes through the team workflow. Switching the workspace view does not move an existing native session.

[User guide](user/README.md) · [Execution ownership](internals/architecture.md)

## Move files to and from a device

In **Files**, drop files or folders from this computer onto a device folder, or use the upload button on a folder’s row. Helios asks before replacing a file and preserves its regular permissions. New uploads start without execute permission. Downloads preserve the owner’s execute permission. **Download** on a row saves a file or folder to Downloads on this computer. Only regular files and folders can be downloaded. Helios skips links and special files inside folders and waits for SSH to finish before saving the download. Uploads wait for agent and Git work on that checkout to finish.

## Set environment values for one computer

Open **Project settings → Agents** and expand **Environment** for a folder and computer. Values stay on that computer, are never written to a `.env` file, and are not shown again after saving. They apply to agent sessions, terminals, scripts and worktree setup started afterward. Agents and commands can read and print them, so use limited test keys.

## Sign in to a device again

When a device shows **Sign in needed**, choose **Sign in**. A connection that needed a code or passphrase stays open and is shared by Helios until it drops or you quit. Helios never asks for a code in the background and never saves one. If a device’s host key changes, Helios refuses to connect and shows both fingerprints.

Leaving **Devices** cancels an unfinished sign-in. To move a device to a new address, choose **Edit** and enter the address. **Auto** uses your SSH configuration. Switching between **Auto** and an explicit port, even 22, requires verification. Helios connects there and keeps the change only if it finds the same device, so its folders, accounts and chats stay attached.

## Create a project from local or SSH folders

1. For SSH folders, open **Settings → Devices** and add the computer. Pick an alias from your SSH config or enter `user@host`. On first contact, compare the fingerprint with the one shown on the computer itself before you trust it. If the computer asks for a password, key passphrase or verification code, enter it in the same place. Helios installs its device service. Choose **Settings → Updates** if an older device service needs an update for folder browsing.
2. Choose **Open project** or **Settings → Projects → Add project**. Add local folders with the native picker. For a connected device, browse from its SSH user’s home directory or enter an absolute path or a path starting with `~/` and choose **Browse**. The folder currently shown is selected.
3. Review the folders. Selecting the same set of folders reopens its project in any order.
4. To link more folders later, choose **Add folders** from the project’s sidebar menu or **Add computer or folder** in the project’s **Computers** tab. Choose a new device and review the source folder. **Set up checkout** clones its Git origin on the device into `~/Projects/<folder>` by default. A matching checkout is reused as-is. Choose **Link existing folder** to browse instead.
5. Select a registered computer in the composer dock. To run an agent over SSH, configure its account on that device in **Settings → Agents**, then choose the account and model in the composer. [Provider setup](user/accounts-and-models.md#connect-the-account-on-the-right-computer)

If you linked a parent directory such as `Projects`, open the project’s **Computers** tab, choose **Edit** beside that folder and select **Set up checkout**. Check the source and destination, then confirm. This changes the project link and leaves the parent directory intact. A clone uses the remote’s default branch. Local edits and unpushed commits stay behind. For a source without a Git origin, you can explicitly allow a one-time file copy without Git history.

For example, add a local frontend and a backend from your connected Linux computer. Expand either folder in Files, or reference files and folders from both with `@` in the composer. The computer name identifies each root and result. To create an SSH-only project, add folders from the device.

To use either folder as its own project, choose **Open project** and select just that folder. Selecting the same set of registered folders opens the existing project. The projects have their own chats and settings. Edits in a shared checkout appear in both projects.

New remote turns use a device-owned account. Earlier **Use local account** runs can be inspected, stopped, or reconciled using their original route.

## After a Linux restart

Helios enables a systemd user service and login lingering for the SSH user where supported. The service starts at boot without a login. Checking for updates leaves a running detached service alone. Update an existing device under **Settings → Updates** to migrate its detached runtime. If systemd or lingering is unavailable, the device card warns that the service will stay down after reboot. Use **Check connection** to start it again.

A Linux restart ends terminal jobs and interrupts active turns. Inspect uncertain work before reconciling it. Helios does not resend those prompts. For service diagnostics, run `systemctl --user list-units 'helios-device-*' --all` and `journalctl --user -u <unit>` as the SSH user.

## Sign in to GitHub on a device

In **Settings → Devices**, select an icon for **This computer** or expand a remote device to choose its icon. The sidebar and workspace use that choice on this desktop.

To change or forget a saved SSH password, expand the computer in **Settings → Devices** and choose **Edit**. Leaving the password blank keeps the saved one. Manage detected agents and their accounts in **Settings → Agents**.

For a GitHub HTTPS origin, expand the computer in **Settings → Devices** to see its active GitHub CLI account. Install GitHub CLI (`gh`) on the device if Helios reports that it is missing. Choose **Sign in to GitHub**, copy the one-time code, and enter it on the GitHub page Helios opens in your local browser. The login and Git credential helper are configured on the remote device. If you signed in outside Helios and Git still needs credentials, run `gh auth setup-git --hostname github.com` as the same SSH user.

## Use the composer dock computer selector

The selector lists only computers with a registered folder in this project. Add another through **Project settings → Computers → Add computer or folder**.

**Check connection** retries a disconnected device. **Open Agents**, **Recover runtime**, **Update runtime** and **Git sign-in** open the relevant settings for that computer when needed. If only SSH is available on a paired device, you can still read registered files. Restore the runtime before saving files, changing Git state or starting a turn.

The closed selector shows **This computer** or the device name. Open it to see each folder’s name, branch and nonzero line additions and deletions. Ahead and behind counts use each branch’s last fetched upstream. Opening the selector does not fetch changes. Matching branch names can point to different commits. Opening the menu leaves the files untouched. Each computer is one choice, even when two folders have the same branch. An offline computer is marked unavailable.

When a paired Linux device stays short of memory, disk or processor time for a minute or more, Helios shows **Low on memory**, **Disk almost full** or **Overloaded** beside it in the computer selector and **Settings → Devices**. Select the warning for the current readings and the Helios chats and terminals using the most memory. **Open** takes you to a saved chat or tab. You can also **Stop** a running chat or interactive shell. A current reading lets you stop a shell even if its tab is missing. A full disk links to **Settings → Worktrees**. **Hide** lasts until the problem clears and returns. Readings older than two minutes are marked old, and missing ones show as unknown. Warnings never block sending, stop work or change the computer.

The checkmark shows where the chat works, including when it uses an isolated worktree. In a new chat, choose a computer to set the first turn’s checkout. In an existing top-level chat, choosing another computer [moves the chat with its code](#continue-a-chat-on-another-computer-with-its-code). Changes shows files from every registered folder on the selected computer. Search or refresh all folders together. Each diff and stage action uses the file’s own checkout. The Git menu asks which repository to use when several are available.

The working checkout supplies previews and the first shell. Use **New terminal tab** to choose any available project folder. Local and SSH tabs share the dock. Each chat remembers its tabs, selected shell and dock visibility across desktop restarts. Hiding the dock leaves shell jobs running. Quitting Helios ends Mac shells and leaves Linux shells running. Reopening a saved device tab reattaches to its shell and shows recent output. The device saves up to 1 MiB per shell and marks gaps in the replay. An ended shell shows its exit status when known and offers **Restart**. Closing a tab ends its shell and jobs. To stop a shell whose tab is missing, open **Settings → Devices**, expand the computer and select **Stop** beside its terminal. In a multi-folder project, an empty terminal dock lists the folders to open. If the device service restarted while a shell was active, inspect its processes before choosing **Restart**. A named computer also sets the execution target for the next turn, using an account configured for that device. An existing run keeps its original account and location. Project mappings and the chat’s new worktree persist. The Files tree shows all registered roots and the active worktree.

A new side chat starts with its parent’s computer. Use the side chat’s composer dock to choose a computer for its follow-ups independently. Chats in the same project can run together on a shared checkout or on different computers. Each running chat keeps the computer and folder recorded when its turn started. When Helios reports an incompatible device service, open **Settings → Updates** and choose **Update runtime** under that computer.

## Work in both folders from the same chat

With Workspace auto, Antigravity and Claude Code can work in all registered project folders on their execution computer. They start in the active checkout and receive the other folders as additional roots, including when resuming a chat. An isolated worker receives only its assigned checkout. Cursor keeps one session in its recorded checkout. Workspace auto also covers verified native file requests in sibling folders registered on that computer. The runtime executing the turn checks the paths.

Ask the selected agent to inspect or edit the related folders. Normal Codex Build turns use native commands, edits, and Git across all registered project folders on their computer. The same account continues its native chat when the working folder changes. Codex uses the project bridge to reach other computers. Bridge edits run in a sandbox on the target computer and require Codex CLI 0.171.0 or later there. The runner uses no model session there. Approvals show the chosen computer and working directory. For branch creation, staging, commits, and pushes on another computer, use a native turn there. To use a different agent, ask in the same prompt, for example “Ask Codex to review both sets of changes.” [Command permissions and recovery](../hub/README.md#direct-project-access)

## Continue a chat on another computer with its code

Finish the current response and send or remove queued messages. Choose another computer in the composer dock or with `/device`. Selecting it starts the transfer immediately, including unpushed commits, uncommitted edits and eligible untracked files from the working checkout. Both computers need to be available, with registered checkouts that share Git history. No push or Git remote is needed.

The dock shows the destination while the move runs. Click the activity icon in the top right to see the current step or stop a running setup command. You can still check progress after switching chats. Progress clears automatically. Helios tries the same agent and model there, then the project’s default for that computer, then the first available signed-in model. If the destination lacks a matching checkout or a signed-in agent, the chat stays put and the title bar explains what to fix. After verification, check the selected model and approve any required worktree setup before sending your next message.

The chat continues in a new worktree on its own `helios/chat-…` branch, at the commit you were on. Your edits arrive uncommitted and unstaged. The original checkout keeps its branch, index and files, and an original chat worktree stays listed in **Settings → Worktrees**. Continuing back creates another new worktree. It never writes into the folder you started from, so bring the result into your main checkout with Git.

Ignored files, `.env` files (except templates and examples), recognized credential and key files, dependency folders, nested repositories, native sessions and edits in other repositories stay behind. A title bar notice lists missing environment names. Set any required [environment values](#set-environment-values-for-one-computer) on the destination separately.

Helios refuses a move when the repository uses submodules or Git LFS, a merge or conflict is unfinished, an unpushed commit contains a credential or `.env` file, more than 5,000 files qualify for transfer, or the commits and files total more than 100 MB before compression. Resolve the reported issue before choosing the computer again.

| When a move stops | What happens |
| --- | --- |
| The source changed during capture | Nothing is sent. Choose the computer again. |
| The connection drops while sending | The chat stays on its original computer and nothing is created on the other one. Start again when you are ready. |
| The connection drops while the worktree is created, or Helios quits then | Helios reads the other computer’s receipt once. Select **Check** to look again, or **Keep on original computer** and **Confirm** to stop checking. A copy may remain on the other computer. Helios never resends the move automatically. |
| The device runs an older Helios service | Helios stops before sending anything and asks you to update it in **Settings → Updates**. |

## Example · Continue a local diagnosis on Linux

Suppose you diagnosed a login bug on your Mac and wrote a reproduction in a new, untracked test file. Select the Linux computer. Once the move finishes, ask the agent to run the test. The agent works in the new Linux worktree with the reproduction. Both original checkouts and any open terminals keep their own state. [Switching and handoffs](user/agents-and-chats.md#switch-agents-in-the-same-chat)

## Quit while a device works

Queue a follow-up in the same chat on the same Linux account and checkout. Wait for **Queued on device** before quitting the Mac app. Linux sends the message once the preceding turn succeeds, with the model, permissions and attachments you selected. **Confirming device handover** means the Mac is still checking ownership. Reconnect to confirm the outcome without sending another copy.

Stop or failure holds the next message for **Resume**. An uncertain outcome waits for verification. Edit, Delete and Steer first withdraw the message from Linux and are unavailable while disconnected. The Mac still handles approvals, delegated results, shared project references and PR watches. Keep it open for messages labeled **Waiting on Mac** and for devices without the queue update.

## When a device goes offline

| When the connection drops | What to do |
| --- | --- |
| Before you send | Reconnect the selected device. Moving an existing chat needs both computers online. Helios reports the unavailable route in place. |
| While an agent is running | Open the original chat after reconnecting. The device-owned agent may have continued. Helios reads the original receipt and run updates. If the outcome stays uncertain, inspect the original checkout before reconciling. |
| While a Git operation was in progress | Inspect the device's branch, index, and worktree before taking another action. An interrupted write may already have taken effect. |
| While a terminal was open | Reconnect and inspect the current shell state. The terminal can report a gap in the output it was able to recover. |

[Recover a run](operations/hub-and-recovery.md#recover-a-run)

## Manual verification

Use a disposable repository or branch for the editing checks.

Before checking execution, create a project from a single SSH folder and a separate project from mixed local and SSH folders. Reopen the mixed project by selecting both folders. Use **Add folders** to attach another folder. Its project name and chats should be preserved. If any selected folder fails verification, the dialog should retain the selection and the project should remain unchanged.

1. **Verify the computer and path.** Open the terminal dock and add a tab for each mapped folder. Run `hostname`, `pwd`, `git remote -v`, and `git rev-parse HEAD` in each tab. Expect its own computer, path, and repository. Change the computer in the composer dock and confirm both terminals stay in the dock. For a new collaboration, align the base commit on the checkouts before assigning work.
2. **Verify folder routing.** Create distinguishable disposable files with the same relative path in the local and remote checkout. Open each from Files and from its sent file mention. Check the computer label and contents. Select **This computer** to review its changes and verify the remote file is still accessible under the remote root in Files. Remove the disposable files when finished.
3. **Verify account ownership.** Add a participant using the remote device's labeled account. Ask it to report its hostname and working directory. Compare those with the terminal. Check the account identity in Settings → Agents. Switch computers between turns and confirm the earlier run retains its recorded account and execution location.
4. **Verify worker isolation.** Give a worker a small edit, then open the delegated chat to inspect its worktree. The mapped main checkout should stay unchanged until you review and integrate the result. Integration requires a clean, compatible base; a divergent checkout should be rejected rather than overwritten.
5. **Verify reconnect.** During a harmless remote task, temporarily disconnect the network and restore it. Expect a disconnected/uncertain state followed by reconciliation of the original run. Do not resubmit the prompt to recover it. The terminal may report a gap if older output is unavailable; input must not be replayed. Confirm there is only one run/result for the original submission.
6. **Verify unavailable-device behavior.** Select a mapped device that becomes unreachable and refresh Files/Changes. Expect an error for that device, never local files presented under its name. The selector should continue to identify the selected computer.
7. **Verify queued work.** During a long Linux turn, queue “Report the working directory once.” Wait for **Queued on device**, quit Helios and let the Linux turn finish. Reopen without resending. After the device confirms success, expect one follow-up on its saved route. Repeat with **Stop** and confirm the follow-up stays held.
8. **Verify device setup.** Choose a new device under **Add computer or folder**. Confirm the default checkout and verify the linked folder is the repository root. Try editing the link to a destination containing an unrelated repository. Expect an error and the original link to remain. Compare the selector with `git status -sb` in each checkout. An unchanged, up-to-date branch shows only its name and folder.
9. **Verify persistence.** Restart Helios. The chat and folders should remain. An SSH-only project should reopen on its registered computer, and an offline device should be shown as unavailable.

These checks exercise the devices, tools, and logins in your setup.

### Agent sign-in and updates

Choose the device in **Settings → Agents**, then choose **Sign in**. Helios opens the provider page on this Mac. Remote Codex and Antigravity Enterprise can receive browser callbacks through a temporary SSH forward. Paste a code only when the provider page returns one. Use **Copy link** to choose a different browser profile. The selected device stores its own login and native history.

**Settings → Updates** checks the device runtime against your local hub build. If an update is blocked, the device card lists the terminal folders and links to saved chat tabs where available. Older devices may report only that work is active. Finish the listed activity or choose **Stop processes and update…**. Confirming interrupts active Helios agent runs and ends Helios terminal jobs on that device, including foreground programs. If Linux refuses to stop a job, the card shows the terminal folder, process ID and available user IDs. Stop the job from an account that owns it before retrying. Helios checks device health again before replacement. Resolve pending sign-ins, installations and uncertain operations if the update remains blocked. A reachable SSH computer can serve files while its agent runtime needs an update.

For a paired device whose Helios service is down, choose **Recover runtime**. Helios uses SSH to check whether it can start the bundled runtime with the device’s existing state. If the machine itself is suspended, resume it with its hosting provider first.

The same page offers Helios-managed Codex builds on devices and managed Antigravity releases on computers with a managed Antigravity installation or account. Select the install or update action under the computer that owns the agent. Rebuild the desktop and bundled hub locally.
