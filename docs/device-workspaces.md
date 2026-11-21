# One project on multiple computers

Helios keeps one logical project and shared chat in the hub. Each connected computer has its own checkout, native agent sessions, and Codex account. A remote computer can use its own subscription; it does not need your hub computer's credentials.

| Computer | Example checkout | Account |
| --- | --- | --- |
| Your Mac | `/Users/you/Dev/my-app` | Your local Codex login |
| Linux development machine | `/home/you/projects/my-app` | That machine's Codex login |
| Linux build machine | `/srv/projects/my-app` | That machine's Codex login |

These are separate folders for the same repository, not a shared filesystem. Helios can clone the repository when you add a device. Later edits stay in each checkout. Use Git to share committed work, or review and integrate a worker's captured changes through the team workflow. Switching the workspace view does not move an existing native session.

## Connect and map a project

1. Open the local checkout as a Helios project.
2. Give each remote Linux computer Git access to the project’s SSH or HTTPS origin. Authenticate Codex on that computer using the account you want it to use. Install Node 24+, Git, and Python 3 for terminals. The current runtime pins Codex to `0.171.0`; use the compatibility/update controls if Helios reports a mismatch.
3. Establish SSH access from the hub computer, including accepting the machine's host key. In **Settings → Devices**, add the SSH host or SSH alias and connect it. Helios installs its device service and discovers that computer's agent account. Credentials stay on that computer.
4. Open the Settings tab named for the project, choose a connected device, and click **Add device**. Alternatively, select the project in **Settings → Devices** and click **Add project**. The suggested folder is `~/Projects/<project-name>`. Helios uses a matching checkout in place or clones the repository’s default branch into a new folder. Repeat for additional computers, mapping each to the same Helios project.
5. In the shared chat, add a participant and select the model/account belonging to that computer. The account label includes the device name. That participant runs there. A worker receives an isolated contributor worktree.

The alternative **Use a hub account** keeps the native session on the hub and uses the remote computer for execution. It requires a compatible Codex executor. Choose device-owned accounts for independent subscriptions and native histories.

## Use the titlebar computer selector

The computer selector appears immediately before the branch control. It lists all saved computers and shows the project’s linked folder where available. Switching to a device filters the project list. If the current project has no checkout there, select a project or add one.

- **Follow active agent**: inspect the selected participant's execution workspace, including its worker worktree when present.
- **This computer**: inspect the original local project checkout.
- **A named computer**: inspect the project's mapped checkout on that computer.
- **Manage devices…**: open Settings directly to Devices.

The selection changes files, diffs, branch operations, terminals, and preview routing. It does not choose an agent or account, synchronize code, change the chat, or migrate a running process. To send agent work elsewhere, select or add a participant with that device's account. Workspace-view choices last for the current app session and are separate from persisted project mappings.

## Manual verification

Use a disposable repository or branch for the editing checks.

1. **Verify the computer and path.** Select each mapped computer, open the terminal, and run `hostname`, `pwd`, `git remote -v`, and `git rev-parse HEAD`. Expect the selected computer's mapped path and repository. For a new collaboration, align the base commit on the checkouts before assigning work.
2. **Verify view isolation.** Create a small untracked file in the selected remote checkout. It should appear in that computer's Files/Changes view. Select **This computer**: the remote-only file should not appear locally. Switch back: it should still be present remotely. Remove the disposable file when finished.
3. **Verify account ownership.** Add a participant using the remote device's labeled account. Ask it to report its hostname and working directory. Compare those with the terminal. Check the account identity in Settings → Agents; do not ask the agent to print credentials. Selecting another computer in the titlebar must not change this participant's account or execution host.
4. **Verify worker isolation.** Give a worker a small edit, then use **Follow active agent** to inspect its worktree. The mapped main checkout should stay unchanged until you review and integrate the result. Integration requires a clean, compatible base; a divergent checkout should be rejected rather than overwritten.
5. **Verify reconnect.** During a harmless remote task, temporarily disconnect the network and restore it. Expect a disconnected/uncertain state followed by reconciliation of the original run. Do not resubmit the prompt to recover it. The terminal may report a gap if older output is unavailable; input must not be replayed. Confirm there is only one run/result for the original submission.
6. **Verify unavailable-device behavior.** Select a mapped device that becomes unreachable and refresh Files/Changes. Expect an error for that device, never local files presented under its name. The selector should continue to identify the selected computer.
7. **Verify persistence.** Restart Helios. Project mappings and the chat should remain. Choose the computer again to inspect its checkout; the temporary workspace-view choice is not a device migration.

Automated tests were not added or run for this feature. TypeScript compilation checks implementation consistency; live SSH/account behavior still needs verification on your connected machines.

## Relationship to T3 Code and Orca

[T3 Code remote access](https://github.com/pingdotgg/t3code/blob/main/docs/user/remote-access.md) connects clients to machine-owned environments over pairing or SSH. Its SSH mode keeps projects, provider credentials, and agent work on the remote machine. Existing threads stay on their original machine even when new-thread placement changes.

[Orca SSH worktrees](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/ssh.mdx) provides remote agent work over SSH, with saved targets and remote worktree execution.

Helios follows the host-owned runtime/account approach and adds explicit checkout mappings and participants within one shared chat. Accessing one hosted checkout from several clients is a different workflow from coordinating several independent execution computers. The workflow above covers the latter; Helios does not yet provide T3's general multi-client pairing experience or transparent native-session migration.
