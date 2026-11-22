# Workspaces and Team

[Internals guide](README.md) · [User guide to delegation](../user/collaboration.md)

A project groups checkouts. The workbench resolves a folder to inspect, while run admission resolves the account and folder that will execute a turn. A Team assignment adds a third location when needed, the destination checkout where an approved worker patch will be applied.

## Resolve the workspace

| Selection | Folder resolution |
| --- | --- |
| This computer | Use the project's original local checkout. |
| Named device | Look up the checkout mapped to that project and device. If the device is unavailable, surface that route's error. |
| Follow active agent | Use the participant's recorded execution folder when available. A worktree stays visible here even when the named device points to the main checkout. |

The persisted execution location protects work after a disconnect or computer switch. In particular, the device workbench pins a remote terminal session ID to its original host and directory. Changing the project view does not move that shell. [Device workbench](../../hub/deviceWorkbench.ts) · [Routing example](architecture.md#example--three-ways-to-work-on-the-same-repository)

## Admit a Team assignment

The first participant leads the chat. An assignment names the worker and records the intended integration destination when it is created. An agent-created assignment also records the parent run. Team waits for an ordinary turn in the same chat to settle before starting writing work. Eligible workers then run through the normal runtime in separate worktrees.

For the first assignment, Helios prepares a detached worktree at the recorded Git commit of the worker's checkout. It requires a clean checkout. A subsequent assignment can reuse the worker's directory and native session. A reused worktree must be clean and able to fast-forward to the latest base. An existing session in the main checkout cannot be moved into a worker worktree through assignment.

A peer question uses a different path. It runs the recipient in enforced read-only mode in its established workspace, where scheduling allows the read. A completed reply goes into the shared chat. Team does not capture a patch for it. [Assignment and peer scheduling](../../hub/team.ts) · [Worktree preparation](../../hub/teamDevices.ts)

## Capture and integrate a result

```mermaid
flowchart TD
    A["Worker completes in its own worktree"]
    A --> B["Stage changed files in a temporary index"]
    B --> C["Diff the captured tree against the recorded base"]
    C --> D["Save the patch for review"]
    D --> E{"User approves and destination is clean at the base?"}
    E -- "Yes" --> F["Check and apply patch to the destination index"]
    E -- "No" --> G["Keep the worker checkout available"]
```

The temporary index captures tracked changes, non-ignored untracked files, and binary changes without touching the worker's staging area. Helios saves the patch as an artifact. Integration checks the destination's head and status, then checks that the patch can apply to the index and worktree. Applying it stages the changes for review and commit.

For example, a Linux worker starts from commit `A`, and the assignment records the Mac checkout as the integration destination. The Linux checkout supplies the result. When you choose **Integrate reviewed changes**, the Mac checkout must still be clean at `A`. If it has moved to `B`, the Linux worktree remains available for manual integration. [Patch capture and application](../../hub/teamWorkspace.ts) · [Destination checks](../../hub/teamDevices.ts)

## Recover an interrupted workspace operation

Device worktree preparation and integration write an operation ID and request digest before changing Git state. A completed receipt returns its stored result on an identical request. A receipt with no result means the effect needs inspection. The device blocks another conflicting operation on that folder while the old receipt remains unresolved.

If SSH fails partway through integration, inspect the destination's head, index, and files, and keep the worker checkout. Reconciliation records that the unresolved operation was reviewed. It does not apply the patch again. This receipt is separate from the worker's run, which can already have completed successfully. [Device operation receipts](../../hub/deviceService.ts)

Next, [read how run and workspace records are stored](orchestration-and-storage.md).
