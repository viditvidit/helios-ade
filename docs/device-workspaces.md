# One project on multiple computers

Helios keeps one logical project and shared chat in the hub. Each connected computer has its own checkout. A device-owned account keeps its credentials and native agent sessions on that device. With **Use local account**, the Codex account and native session stay on the hub and the remote executor works in the device's checkout.

| Computer | Example checkout | Account |
| --- | --- | --- |
| Your Mac | `/Users/you/Dev/my-app` | Your local Codex login |
| Linux development machine | `/home/you/projects/my-app` | That machine's Codex login |
| Linux build machine | `/srv/projects/my-app` | That machine's Codex login |

These are separate folders for the same repository, not a shared filesystem. Helios can clone the repository when you add a device. Later edits stay in each checkout. Use Git to share committed work, or review and integrate a worker's captured changes through the team workflow. Switching the workspace view does not move an existing native session.

[User guide](user/README.md) · [Execution ownership](internals/architecture.md)

## Connect and map a project

1. Open the local checkout as a Helios project.
2. Give each remote Linux computer Git access to the project’s SSH or HTTPS origin. Install Git, Python 3 for terminals, and a Node installation that supports `fetch` and `AbortSignal.timeout`.
3. Establish SSH access from the hub computer, including accepting the machine's host key. In **Settings → Devices**, add the SSH host or SSH alias and connect it. Helios installs its device service. For a device-owned account, choose that device in **Settings → Agents** and configure the provider there. For the Codex executor route, see the [hub guide](../hub/README.md#connected-computers). [Provider setup](user/accounts-and-models.md#connect-the-account-on-the-right-computer)
4. Open the Settings tab named for the project, choose a connected device, and click **Add device**. Alternatively, select the project in **Settings → Devices** and click **Add project**. The suggested folder is `~/Projects/<project-name>`. Helios uses a matching checkout in place or clones the repository’s default branch into a new folder. Repeat for additional computers, mapping each to the same Helios project.
5. In the shared chat, select the computer in the titlebar and choose its account and model in the composer. The account label includes the device name. When you assign an isolated task through **Team**, the worker receives a contributor worktree.

**Use local account** keeps the native session on the hub and uses the remote computer for execution. It requires a compatible Codex executor. Choose the device's account for independent subscriptions and native histories.

## Sign in to GitHub on a device

For a GitHub HTTPS origin, expand the computer in **Settings → Devices** to see its active GitHub CLI account. Install GitHub CLI (`gh`) on the device if Helios reports that it is missing. Choose **Sign in to GitHub**, copy the one-time code, and enter it on the GitHub page Helios opens in your local browser. The login and Git credential helper are configured on the remote device. If you signed in outside Helios and Git still needs credentials, run `gh auth setup-git --hostname github.com` as the same SSH user.

## Use the titlebar computer selector

The computer selector appears immediately before the branch control. It lists all saved computers and shows the project’s linked folder where available. Switching to a device filters the project list. If the current project has no checkout there, select a project or add one.

- **Follow active agent**: inspect the selected participant's execution workspace, including its worker worktree when present.
- **This computer**: inspect the original local project checkout.
- **A named computer**: inspect the project's mapped checkout on that computer.
- **Manage devices…**: open Settings directly to Devices.

The selection changes files, diffs, branch operations, terminals, and preview routing. A named computer also sets the execution target for the next turn, using its account setting in Devices. An existing run keeps its original account and location. Workspace-view choices last for the current app session, and project mappings persist.

Side chats follow their parent chat's selected computer for new turns. A running side chat keeps the computer and folder recorded when it started. Reconnect a device in **Settings → Devices** when Helios asks to update its service.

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

1. **Verify the computer and path.** Select each mapped computer, open the terminal, and run `hostname`, `pwd`, `git remote -v`, and `git rev-parse HEAD`. Expect the selected computer's mapped path and repository. For a new collaboration, align the base commit on the checkouts before assigning work.
2. **Verify view isolation.** Create a small untracked file in the selected remote checkout. It should appear in that computer's Files/Changes view. Select **This computer**: the remote-only file should not appear locally. Switch back: it should still be present remotely. Remove the disposable file when finished.
3. **Verify account ownership.** Add a participant using the remote device's labeled account. Ask it to report its hostname and working directory. Compare those with the terminal. Check the account identity in Settings → Agents. Switch computers between turns and confirm the earlier run retains its recorded account and execution location.
4. **Verify worker isolation.** Give a worker a small edit, then use **Follow active agent** to inspect its worktree. The mapped main checkout should stay unchanged until you review and integrate the result. Integration requires a clean, compatible base; a divergent checkout should be rejected rather than overwritten.
5. **Verify reconnect.** During a harmless remote task, temporarily disconnect the network and restore it. Expect a disconnected/uncertain state followed by reconciliation of the original run. Do not resubmit the prompt to recover it. The terminal may report a gap if older output is unavailable; input must not be replayed. Confirm there is only one run/result for the original submission.
6. **Verify unavailable-device behavior.** Select a mapped device that becomes unreachable and refresh Files/Changes. Expect an error for that device, never local files presented under its name. The selector should continue to identify the selected computer.
7. **Verify persistence.** Restart Helios. Project mappings and the chat should remain. Choose the computer again to inspect its checkout; the temporary workspace-view choice is not a device migration.

These checks exercise the devices, tools, and logins in your setup.
