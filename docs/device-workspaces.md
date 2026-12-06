# One project on multiple computers

Helios keeps one logical project and shared chat in the hub. A project can start from a local or SSH folder and group other folders across connected computers and repositories. A device-owned account keeps its credentials and native agent sessions on that device.

| Computer | Example checkout | Account |
| --- | --- | --- |
| Your Mac | `/Users/you/Dev/my-app` | Your local Codex login |
| Linux development machine | `/home/you/projects/my-app` | That machine's Codex login |
| Linux build machine | `/srv/projects/my-app` | That machine's Codex login |

Use folders from the same repository to share changes through Git. You can also attach separate repositories, such as a local frontend and a remote backend. Helios can set up a device checkout from any registered local folder. Later edits stay in each checkout. Use Git to share committed work, or review and integrate a worker's captured changes through the team workflow. Switching the workspace view does not move an existing native session.

[User guide](user/README.md) · [Execution ownership](internals/architecture.md)

## Create a project from local or SSH folders

1. For SSH folders, establish SSH access from the hub computer, including accepting the machine’s host key. Connect the host or alias in **Settings → Devices**. Helios installs its device service. Choose **Settings → Updates** if an older device service needs an update for folder browsing.
2. Choose **Open project** or **Settings → Projects → Add project**. Add local folders with the native picker. For a connected device, browse from its SSH user’s home directory or enter an absolute path or a path starting with `~/` and choose **Browse**. The folder currently shown is selected.
3. Review the folders. Selecting the same set of folders reopens its project in any order.
4. To link more folders later, choose **Add folders** from the project’s sidebar menu or **Add computer or folder** in the project’s **Computers** tab. The dialog closes after saving the folders. Choose **Set up a checkout from a local folder** to copy a registered local folder or clone its repository to a device without a linked folder.
5. Select a registered computer in the composer dock. To run an agent over SSH, configure its account on that device in **Settings → Agents**, then choose the account and model in the composer. [Provider setup](user/accounts-and-models.md#connect-the-account-on-the-right-computer)

For example, add a local frontend and a backend from your connected Linux computer. Expand either folder in Files, or reference files and folders from both with `@` in the composer. The computer name identifies each root and result. To create an SSH-only project, add folders from the device.

To use either folder as its own project, choose **Open project** and select just that folder. Selecting the same set of registered folders opens the existing project. The projects have their own chats and settings. Edits in a shared checkout appear in both projects.

New remote turns use a device-owned account. Earlier **Use local account** runs can be inspected, stopped, or reconciled using their original route.

## Sign in to GitHub on a device

In **Settings → Devices**, select an icon for **This computer** or expand a remote device to choose its icon. The sidebar and workspace use that choice on this desktop.

For a GitHub HTTPS origin, expand the computer in **Settings → Devices** to see its active GitHub CLI account. Install GitHub CLI (`gh`) on the device if Helios reports that it is missing. Choose **Sign in to GitHub**, copy the one-time code, and enter it on the GitHub page Helios opens in your local browser. The login and Git credential helper are configured on the remote device. If you signed in outside Helios and Git still needs credentials, run `gh auth setup-git --hostname github.com` as the same SSH user.

## Windows PC over LAN

A Windows PC pairs without SSH. It runs the Helios companion: this release's device runtime, started for your Windows account with its own data folder under `%USERPROFILE%\.helios\devices\lan`. Windows support is not tested on Windows yet; see the status table in the hub README.

1. **Install Node.js 22.13 or later and Git for Windows** on the PC. Helios uses the system Node, not a bundled copy. Git for Windows provides the `git` command the project tools use. Open a new terminal afterwards, and confirm with `node --version` and `git --version`.
2. **Copy the release folder** to the PC, for example `C:\Helios\companion`. On the Mac, create it with `npm run package:companion -- <folder>`. The folder contains `hub\companion.mjs`, `hub\server.js`, `release.json`, and the packages the runtime loads. The folder can be copied as is.
3. **Register the companion** from a terminal in that folder: `node hub\companion.mjs install`. This creates a per-user Scheduled Task named **Helios companion** that runs at logon, and starts it now. It is not a Windows service, so it runs only while you are signed in. Use `node hub\companion.mjs run` to run it in the foreground instead, for example to watch its output.
4. **Allow the network prompt.** When the runtime first listens, Windows Defender Firewall may ask about Node.js. Allow it on **Private networks**. Public networks are not used for pairing.
5. **Read the pairing link.** The runtime writes `%USERPROFILE%\.helios\devices\lan\data\pairing.txt`, which holds a `helios-pair://` link, and prints the same link to its output. The code in the link works once and expires after five minutes. After a successful pairing, the runtime writes a new code.
6. **Pair it on the Mac.** Open **Settings → Devices → Pair a Windows PC**, enter a name and paste the link. Helios reads the PC's certificate, checks its fingerprint against the link, then sends the code. The row shows **LAN connected** when the pairing and first read succeed.

Pairing uses the address shown in the link. The runtime listens on `0.0.0.0:7777` by default; set `HELIOS_COMPANION_LAN` before `run` to choose another `host:port`.

**Remove** on the row revokes the pairing when the PC answers. If the PC is offline, delete `lan-pairings.json` in the data folder to end its access.

Working on a Windows PC: a folder such as `C:\Users\you\proj` can be added in **Add folders**, browsed in the folder picker, and used for runs and delegations. Those paths validate with Windows rules. Folder browsing, Git reads and actions, and the agent connection use the same device routes as the SSH devices. Agent CLIs installed as npm `.cmd` shims are supported. Windows terminals, project commands, previews and port sharing, GitHub sign-in, chat imports, project setup and copy, and updates are not available yet. To update the companion, run `uninstall`, replace the release folder, and run `install` again. This procedure has not been tested on Windows.

## Pair a computer on the local network

For other computers, start the runtime by hand with a LAN listener, then pair from **Settings → Devices → Pair a Windows PC**. For example:

```sh
HELIOS_DEVICE=1 HELIOS_HUB_TOKEN=<64 hex characters> HELIOS_DEVICE_LAN=0.0.0.0:7777 node hub/server.js --data-dir <device data folder>
```

The runtime creates a self-signed certificate in its data folder the first time and writes `pairing.txt` with a link such as `helios-pair://192.168.1.20:7777#fp=…&code=…`. The fingerprint in the link must match the certificate the device presents, and the code works once and expires after five minutes.

To remove a LAN computer, use **Remove** on its row and confirm. Removal is refused while the computer owns a project, imports, or chats that use its accounts.

## Use the composer dock computer selector

The closed selector shows **This computer** or the device name. Open it to see a branch and added/deleted line counts for each registered folder under its computer. Each computer is one choice, even when two folders have the same branch. An offline computer is marked unavailable.

Select a computer to use the chat’s last valid checkout there, or the project’s default checkout for a new chat. **Follow active agent** uses the recorded working checkout, including an isolated worktree. Changes shows files from every registered folder on the selected computer. Search or refresh all folders together. Each diff and stage action uses the file’s own checkout. The Git menu asks which repository to use when several are available.

The working checkout supplies previews and the first shell. Use **New terminal tab** to choose any available project folder. Local and SSH tabs share the dock. Each chat remembers its tabs, selected shell and dock visibility across desktop restarts. Hiding the dock leaves shell jobs running. Quitting Helios and closing a terminal tab end the shell and its jobs. After a relaunch, a saved tab offers **Restart**. In a multi-folder project, an empty terminal dock lists the folders to open. If the computer or runtime restarted and the shell ended, choose **Restart** to open a new one. A named computer also sets the execution target for the next turn, using an account configured for that device. An existing run keeps its original account and location. Workspace-view choices last for the current app session, and project mappings persist. The Files tree shows all registered roots and the active worktree.

A new side chat starts with its parent’s computer. Use the side chat’s composer dock to choose a computer for its follow-ups independently. Chats in the same project can run together on a shared checkout or on different computers. Each running chat keeps the computer and folder recorded when its turn started. When Helios reports an incompatible device service, open **Settings → Updates** and choose **Update runtime** under that computer.

## Work in both folders from the same chat

With Workspace auto, Antigravity and Claude Code can work in all registered project folders on their execution computer. They start in the active checkout and receive the other folders as additional roots, including when resuming a chat. An isolated worker receives only its assigned checkout. Cursor keeps one session in its recorded checkout. Workspace auto also covers verified native file requests in sibling folders registered on that computer. The runtime executing the turn checks the paths.

Ask the selected agent to inspect or edit the related folders. Normal Codex Build turns use native commands, edits, and Git across all registered project folders on their computer. The same account continues its native chat when the working folder changes. Codex uses the project bridge to reach other computers. Bridge edits run in a sandbox on the target computer and require Codex CLI 0.171.0 or later there. The runner uses no model session there. Approvals show the chosen computer and working directory. For branch creation, staging, commits, and pushes on another computer, use a native turn there. To use a different agent, ask in the same prompt, for example “Ask Codex to review both sets of changes.” [Command permissions and recovery](../hub/README.md#direct-project-access)

## Example · Continue a local diagnosis on Linux

Suppose you diagnosed a login bug in a Cursor turn on your Mac and want to fix it using a Linux-owned Codex account. Map the project to Linux, select the Linux computer, and choose its account and model in the same chat. Before sending, check **Runs on** in the composer. The new participant receives the relevant diagnosis and runs tools in the mapped Linux checkout.

If the original turn edited an untracked file on the Mac, that file belongs to the Mac checkout. Bring the required changes to Linux before asking Codex to use them. Your local terminal and Linux terminal each show their own state. Returning to the Mac account in the same chat lets you continue its original native session. [Switching and handoffs](user/agents-and-chats.md#switch-agents-in-the-same-chat)

## When a device goes offline

| When the connection drops | What to do |
| --- | --- |
| Before you send | Reconnect the selected device or explicitly choose an available execution route. Helios reports the unavailable route in place. |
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
4. **Verify worker isolation.** Give a worker a small edit, then use **Follow active agent** to inspect its worktree. The mapped main checkout should stay unchanged until you review and integrate the result. Integration requires a clean, compatible base; a divergent checkout should be rejected rather than overwritten.
5. **Verify reconnect.** During a harmless remote task, temporarily disconnect the network and restore it. Expect a disconnected/uncertain state followed by reconciliation of the original run. Do not resubmit the prompt to recover it. The terminal may report a gap if older output is unavailable; input must not be replayed. Confirm there is only one run/result for the original submission.
6. **Verify unavailable-device behavior.** Select a mapped device that becomes unreachable and refresh Files/Changes. Expect an error for that device, never local files presented under its name. The selector should continue to identify the selected computer.
7. **Verify persistence.** Restart Helios. The chat and folders should remain. An SSH-only project should reopen on its registered computer, and an offline device should be shown as unavailable.

These checks exercise the devices, tools, and logins in your setup.

### Agent sign-in and updates

Choose the device in **Settings → Agents**, then choose **Sign in**. Helios opens the provider page on this Mac. Remote Codex and Antigravity Enterprise can receive browser callbacks through a temporary SSH forward. Paste a code only when the provider page returns one. Use **Copy link** to choose a different browser profile. The selected device stores its own login and native history.

**Settings → Updates** checks the device runtime against your local hub build. If an update is blocked, the device card lists the terminal folders and links to saved chat tabs where available. Older devices may report only that work is active. Finish the listed activity or choose **Stop processes and update…**. Confirming interrupts active Helios agent runs and ends Helios terminal jobs on that device, including foreground programs. If Linux refuses to stop a job, the card shows the terminal folder, process ID and available user IDs. Stop the job from an account that owns it before retrying. Helios checks device health again before replacement. Resolve pending sign-ins, installations and uncertain operations if the update remains blocked. A reachable SSH computer can serve files while its agent runtime needs an update.

For a paired device whose Helios service is down, choose **Recover runtime**. Helios uses SSH to check whether it can start the bundled runtime with the device’s existing state. If the machine itself is suspended, resume it with its hosting provider first.

The same page offers Helios-managed Codex builds on devices and managed Antigravity releases on computers with a managed Antigravity installation or account. Select the install or update action under the computer that owns the agent. Rebuild the desktop and bundled hub locally.
