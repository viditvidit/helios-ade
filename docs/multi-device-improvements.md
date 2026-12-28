# Multi-device improvements and scenarios

**Stage 1 · 28 December 2026** · [Stage 2 — New features](multi-device-new-features.md) · [Device guide](device-workspaces.md)

The goal is to go from connecting a Linux computer to sending the first prompt with confidence about the account, folder and code it will use. Start by checking the three changes already in the working tree. Then make setup and recovery easier to reach from the composer.

| Phase | Scope | Status |
| --- | --- | --- |
| 1 | Queued work, computer selector and checkout setup | Present in the working tree. Live verification pending. |
| 2 | Setup from the selector and device readiness | Implemented on improvements-v1. Live verification pending. |
| 3 | File access, terminals, previews and worktree cleanup | Proposed independently |

## Practice setup

Use the Helios desktop on a Mac and a Linux machine you own. Connect it through **Settings → Devices**. Use a small practice repository with an origin, a branch called `demo` and a committed `marker.txt` containing `A`. Start with only the local folder registered so you can try adding Linux.

For a new device, start with [checkout setup](#3-set-up-the-repository-on-a-new-device). Then select `demo` in both practice checkouts. Open one terminal tab per checkout and record `hostname`, `pwd`, `git status -sb` and `git rev-parse HEAD` in each. Use these as independent checks of what Helios shows.

For execution checks, configure an account on each computer in **Settings → Agents**. Use an ordinary chat with **New worktree** off.

## Phase 1 — Verify the current changes

### 1. Recover a queued follow-up after a disconnect

A Linux agent is running a long check. You queue a second request, lose Wi-Fi and reconnect after the check finishes. Helios needs the original result before it can send the next request.

1. Ask the Linux agent to run `sleep 120` once and report its hostname. While it runs, **Queue** “Print FOLLOWUP-1 and report the working directory.” Avoid **Steer** for this check.
2. Interrupt the Mac’s connection until the device shows unavailable. Leave Linux running. Reconnect without resending either prompt.
3. Confirm one result for the original run. After confirmed success and any linked work settles, expect exactly one follow-up on its saved account, computer and checkout.
4. Repeat with **Stop**. The follow-up should stay held until **Resume**. Failed prerequisites and explicit holds also require intervention. An unknown outcome stays pending for reconciliation.

If the connection returns before the command finishes, the chat should show the original run continuing. Reconnecting must never replay an uncertain command.

[Queue handling](../hub/queuedRuns.ts) · [Recovery guide](operations/hub-and-recovery.md#recover-a-run)

### 2. See what the next message will use

Two checkouts both say `demo`. Your Mac has an unpushed commit and a new file. Linux has neither. Open the [computer selector](../src/app/ComputerSelector.tsx) before switching.

| What to try | What to expect |
| --- | --- |
| Start with both branches tracking an up-to-date upstream. | Each folder shows its name and branch. Omit hashes, zero counts and the word “Clean”. |
| Commit one local change and add one untracked file. | The Mac shows one commit ahead and one changed file. Only nonzero line totals appear. |
| Push the practice commit and fetch on Linux without moving its branch. | Linux shows one commit behind its upstream. Opening the selector itself never fetches. |
| Register a second repository on the same computer, also on `demo`. | One computer choice contains two read-only folder summaries. Each has its own counts. |
| Select Linux and ask for the hostname, directory and new file. | The reply comes from the selected Linux account and checkout. The Mac-only file stays on the Mac. |
| Disconnect Linux, then inspect the selection. | Linux stays visibly unavailable. No work silently moves to the Mac. |

Ahead and behind describe each branch’s **last fetched upstream**. Two folders can both appear up to date against different caches. [Direct checkout comparison](multi-device-new-features.md#1-compare-checkouts-across-computers) answers whether the two folders agree.

### 3. Set up the repository on a new device

You added Atom Computer 1 to a project and saw no branch. One possible cause is a link to the parent `~/Projects` directory. A folder can contain repositories without being a repository itself. Check the registered path before changing it.

1. In the project’s **Computers** tab, choose **Add computer or folder** and select a new Linux device. With a registered local source, expect **Set up checkout** by default. For an existing parent link, choose **Edit** beside the folder and select **Set up checkout**.
2. Review the local source and destination, typically `~/Projects/<folder>`. Confirm setup. Verify the registered path against `git rev-parse --show-toplevel` on Linux. The original parent directory stays intact.
3. Check the alternative cases below.

| Starting point | Expected result |
| --- | --- |
| Source has an origin | The device clones with its own Git access. A fresh clone follows the remote default branch. Local edits and unpushed commits stay on the Mac. |
| Destination already has the matching repository | Reuse it as-is. Preserve its branch and edits. |
| Destination contains an unrelated repository | Refuse setup and preserve the existing project link and files. |
| Source has no origin | Ask before making a one-time filtered copy without Git history. Declining leaves the destination untouched. |
| The right folder already exists elsewhere | **Link existing folder** registers the selected directory directly. |

[Folder dialog](../src/features/Hub/Projects/ProjectFoldersDialog.tsx) · [Checkout setup](../hub/projectSetup.ts) · [Copy exclusions](../hub/projectCopy.ts)

## Phase 2 — Get from a connected device to a working prompt

### 4. Start setup from the computer selector

Choose **Set up** beside **Project not added** on a connected Linux device. The folder dialog opens for that device and the project in the current pane. Review the source, destination, clone behavior and copy exclusions before confirming. The composer keeps its current execution target until you choose another computer.

**Manual check.** With two local repositories, choose the second as the source. Cancel once and verify that no folder was registered. Repeat and confirm. The selector should show the repository root and its actual branch. Reopening setup should preserve the existing link.

### 5. Explain what is blocking execution

SSH can work while Git access, the device service or an agent account still needs attention. Show the relevant blocker beside the computer and link directly to its remedy.

| Scenario to reproduce | Expected action |
| --- | --- |
| Paired computer is offline | Offer **Check connection** and retain the selected destination. |
| SSH works but the service is down or outdated | Offer **Recover runtime** or **Update runtime** as appropriate. Keep available file access usable. |
| A private origin rejects the device’s Git credentials | Identify the affected device and offer its Git sign-in path. |
| Files are accessible but the selected agent has no login | Open **Settings → Agents** on that computer. |
| Account and folder are ready | Show folder names and Git status without account details or full paths. Ask the agent for `hostname` and `pwd` and compare with the terminal. |

Repeat the last check with **Follow active agent** in a worktree. The working directory should match the worker’s worktree. Changing the composer selection must leave active and queued work on their recorded routes.

## Phase 3 — Improve daily Linux development

### 6. Reduce delays opening remote files

On a high-latency connection, opening several files can pay the cost of separate [SSH commands](../hub/hosts.ts). Measure [workbench reads](../hub/deviceWorkbench.ts) first. If connection startup dominates, reuse the connected device service for frequent reads. Preserve path checks and SSH file access when the service needs an update.

**Manual check.** Time ten previously unopened files, a search for the marker and a Changes refresh. Repeat under comparable network conditions with similar uncached files. Record elapsed time and SSH launches. Expect faster reads with identical contents, folder labels and access restrictions.

### 7. Respect the remote shell and keep long sessions usable

The [remote terminal](../hub/remote_terminal.py) starts Bash even when the user normally works in Zsh. The [terminal host](../hub/hostTerminals.ts) also caps a session at 10,000 control requests. Use the configured login shell and keep duplicate-input protection without requiring a restart after extended use.

**Manual check.** Compare `echo "$0"`, `pwd`, `command -v node` and `command -v python3` in a direct SSH login and a Helios tab for the same folder. Check the expected tools and shell. During extended use, disconnect and reconnect. The tab should explain any output gap and never repeat input. Closing the tab or quitting Helios should still end its jobs.

### 8. Find Linux servers in the desktop workbench

A Mac frontend and a Linux preview both listen on port 5173. Extend the [New tab server list](../src/features/Workbench/Browser/useProjectServers.ts) with [device port discovery](../hub/previewPorts.ts). Label each server with its computer, folder and original port. Resolve the actual forwarded port on open.

**Manual check.** Serve visibly different pages on the same original port on both machines. Use distinct receiving ports if needed. Open each entry, switch the composer target and reload both tabs. Each should keep its source. Stopping Linux’s server must never replace its page with the Mac’s page.

### 9. Inspect and remove retained Linux worktrees

Finished delegations can leave large folders on Linux. [Settings → Worktrees](../hub/worktreeCleanup.ts) currently directs users to inspect them on the owning computer. Show size, branch, last activity and blockers. Allow confirmed removal only for verified Helios-owned worktrees. Recheck on the device under the checkout lock, preserving the branch and chat history.

**Manual check.** Use practice worktrees. Only an unused, unchanged, completed worktree should be eligible. Check that untracked or ignored files, open terminals, shared roots, queued work, active or uncertain runs and an unreachable device block removal. Add a file after opening the confirmation dialog. The final check must catch it and leave the folder intact.
