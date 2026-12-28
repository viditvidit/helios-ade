# New multi-device features

**Stage 2 · 28 December 2026** · [Stage 1 — Improvements and scenarios](multi-device-improvements.md) · [Device guide](device-workspaces.md)

These eight proposals cover the Helios desktop and user-provided Linux computers connected over SSH. All eight workflows are pending. The manual checks describe what a future build should do.

Today, switching computers moves the next turn to a different account and checkout. The conversation can continue while the files differ. The first milestone is to answer **“Did Linux actually test my change?”** and let the user open the evidence.

| Phase | User action | Outcome |
| --- | --- | --- |
| 1 | Compare two checkouts, then test a chosen revision on Linux | Know what differs and which code ran |
| 2 | Send selected edits, then continue on another computer | Resume work in the verified folder |
| 3 | Run one check on several computers and inspect resource recommendations | Identify environment-specific failures and choose a suitable machine |
| 4 | Import SSH hosts and start persistent Linux jobs | Spend less time on setup and recover results after desktop exit |

Build **Test this revision on Linux** first if only one major capability fits. It can start with a commit already present on Linux. Checkout comparison can ship independently. Host discovery and persistent jobs are also independent of the transfer workflow.

## Shared practice scenario

Use the [practice setup](multi-device-improvements.md#practice-setup) with a Mac and one Linux device. Use the same practice repository on both. Keep a terminal open in each original folder.

| Name | State |
| --- | --- |
| A | Both machines start on `demo` with `marker.txt` containing `A`. |
| B | On the Mac, change the marker to `B` and commit it. Leave Linux on A. |
| C | After checking B, edit the marker to `C` on the Mac without committing. |

Record the original paths, revisions and working changes before each exercise. Make a Linux-only edit in a separate file to catch accidental overwrites. Inspect the original folders again afterward. Revision details belong in the verification record. The everyday computer selector stays compact.

## Phase 1 — Understand and verify the code

### 1. Compare checkouts across computers

**Scenario.** Both folders show `demo`. Each machine has fetched at a different time, and the same file has edits on both computers. You want to understand the differences before transferring anything.

**Proposed workflow.** In **Changes → Compare with…**, choose a second registered checkout. Verify that the repositories share history. Count commits unique to each side and compare the actual working files, including additions, deletions and edits on both sides. Open file differences in the existing Changes viewer. Keep this operation read-only and separate from the composer’s model Compare action.

**Manual check.** Start at B on the Mac and A on Linux. Edit one additional tracked file differently on both machines and add a distinct file on each. Expect one Mac-only commit, both additions, the marker difference and the overlapping edits. Verify unchanged branch tips, indexes and working files. Try an unrelated repository with the same branch name and a disconnected device. Explain why comparison is unavailable in each case.

### 2. Test this revision on Linux

**Scenario.** Your Mac has commit B. A Linux agent is still working in the original folder at A. You need a Linux result for B without interrupting that work.

1. Select B, a Linux checkout and a check. Resolve the full commit once. If the destination lacks it, explain how to make it available and stop before running the check.
2. Create a fresh [worktree](../hub/gitWorktree.ts) at B under the existing checkout protections. Verify its revision. Show any [environment setup](../hub/worktreeSetup.ts) for approval before running it.
3. Run the selected check on Linux. Use device execution suitable for long checks. The [project command bridge](../hub/projectCommandRunner.ts) has a 40-second limit.
4. Return the computer, folder, verified revision, command, elapsed time, exit status and log to the originating chat. Leave the next agent selection alone.

**Manual check.** Request B before Linux has it. No check should run. Publish B to the practice remote and fetch it on Linux without moving the Linux branch. Run `grep -qx B marker.txt` through the proposed action. Expect a pass in the new worktree and an unchanged original Linux folder at A. Repeat with `grep -qx C marker.txt` and expect a recorded failure. Make another Mac edit and reopen the first result. It should still identify B.

## Phase 2 — Carry unfinished work to Linux

### 3. Send uncommitted changes

**Scenario.** The change at C is ready for an integration check. You want to send one new fixture with it while leaving local configuration and unrelated work behind.

**Proposed workflow.** Preview the source, destination, missing commits, tracked changes, deletions, selected new files and exclusions. Capture the approved version once. Transfer any approved missing commits and the selected changes over SSH into a new worktree. Verify the base and resulting files before running a command. Record progress so an interrupted transfer can be inspected safely.

| Include after review | Leave on the source computer |
| --- | --- |
| Required approved commits, selected edits and deletions, explicitly selected new files | Unselected files, ignored files, local environment files, credentials and installed dependencies |

**Manual check.** Start at C. Select one new fixture and one tracked deletion. Leave a second new file unselected and add an ignored `.env` containing dummy values. Confirm that Linux sees C, the selected fixture and the deletion only. Repeat with an unpushed base commit. Change the source during transfer or interrupt SSH. The result must match the approved snapshot or stop before execution. Never retry an uncertain transfer automatically. Both original folders retain their edits.

### 4. Continue on another computer

**Scenario.** Claude diagnosed a failure on the Mac. A Linux check reproduced it. You want Codex on Linux to fix the problem in the exact folder where it failed.

**Proposed workflow.** Choose **Continue here** on the result, or **Continue on Linux** after reviewing a transfer. Confirm the destination account, model and permissions. Open a linked chat pinned to the verified worktree. Carry relevant decisions, attributed context, the failed command, output and selected attachments. The destination uses its own compatible native session. Keep credentials, existing sessions and queued turns on their original computers.

**Manual check.** Continue from the failed check for C against B. Ask the Linux agent to report its path, change the marker to C and rerun the check. Expect the same worktree, a passing rerun and a reviewable diff in the parent chat. Return to the Mac participant and verify its original session and folder still work. No automatic merge, commit or push occurs.

## Phase 3 — Check several environments

### 5. Run checks across computers

**Scenario.** A script passes locally but fails on Linux. You want to isolate an operating-system difference without changing the implementation between runs.

**Proposed workflow.** Extend **Run Script** to accept one fixed revision, one script and several selected computers. Reuse the isolated verification flow per target. Group the actual revision, duration, exit status and log by computer. Offer **Continue here** on a failed result.

**Manual check.** Choose a practice script that reports the operating system and exits unsuccessfully only on Linux. Select the Mac and Linux at B. Expect a Mac pass and a Linux failure, both tied to B. Disconnect Linux and repeat. The Linux row should show unavailable and the Mac should run exactly once. A missing revision or setup failure should be distinguishable from a failed check.

### 6. Device resources and recommendations

**Scenario.** A small Linux VM handles routine builds. A second Linux machine has the GPU needed for an inference check. You want to know which machine can run it before sending.

**Proposed workflow.** Show available memory, free disk, CPU load, optional GPU information and active runs alongside checkout readiness and available account usage. Explain the recommendation using the task’s requirements and current readings. Let the user accept it for the next action. Never reroute running or queued work.

**Manual check.** Compare the displayed data with the Linux host’s own resource reports. Request a GPU-specific check with an eligible device connected, then offline. If no suitable device is available, explain the missing requirement. Unknown hardware or stale readings must remain identifiable. Dismiss the suggestion and verify the selected computer stays unchanged.

## Phase 4 — Connect and use Linux machines independently

### 7. Easier SSH host discovery

**Scenario.** Your SSH configuration already names several Linux machines. Later, the same server gets a new address.

**Proposed workflow.** Offer **Import SSH hosts** in **Settings → Devices**. Let the user select configured aliases and verify each connection before pairing. For an address change, verify the existing device identity before preserving its project mappings. Keep SSH secrets in their existing stores.

**Manual check.** Select one alias and verify that only that host is added. Reach the same machine through a second address and confirm its folders and accounts remain associated. Try an address belonging to a different machine. Helios must refuse to associate it with the original device.

### 8. Persistent Linux jobs

**Scenario.** You want to start a 40-minute build now, quit Helios and inspect the output later.

**Proposed workflow.** Add an explicit **Run as background job** action. Linux owns the running process, its job ID, working directory, logs, cancellation and final result. Reopening Helios reconnects to that job. Keep the [ordinary terminal lifecycle](device-workspaces.md#use-the-composer-dock-computer-selector) unchanged.

**Manual check.** Start a five-minute command that prints progress as a background job and a second copy in a normal terminal. Quit Helios and reopen it while the job is running. The ordinary shell should have ended. The background job should expose the same ID and accumulated output. Reopen after completion to check the exit status. Repeat with cancellation and verify the process ends once without being restarted.
