# Workspaces and delegated chats

[Internals guide](README.md) · [User guide to delegation](../user/collaboration.md)

A stable project ID groups checkouts across computers. The first registered folder determines where the project opens. The workbench resolves a folder to inspect, while run admission resolves the account and folder that will execute a turn. A Team assignment adds a third location when needed, the destination checkout where an approved worker patch will be applied.

## Resolve the workspace

| Selection | Folder resolution |
| --- | --- |
| This computer | Use a registered local folder. |
| Named device | Use a registered folder on the named device. If the device is unavailable, surface that route's error. |
| Follow active agent | Use the participant's recorded execution folder when available. A worktree stays visible here even when the named device points to the main checkout. |

The persisted execution location protects work after a disconnect or computer switch. In particular, the device workbench pins a remote terminal session ID to its original host and directory. Changing the project view does not move that shell. [Device workbench](../../hub/deviceWorkbench.ts) · [Routing example](architecture.md#example--three-ways-to-work-on-the-same-repository)

## Admit a delegation

The parent stays in its own session and records the linked chat and target route before dispatch. The child uses the selected mapped checkout or an explicit Git worktree. Runtime admission protects the recorded physical folder. The child’s terminal and workbench follow that folder.

Results settle independently of the parent. The delegation record stores the bounded result and parent continuation together. The parent continuation ID derives from the child ID. Restart reads the existing run receipt before deciding whether the continuation still needs dispatch. [Delegation scheduler](../../hub/delegations.ts)

## Capture and integrate a result

This section applies to assignments created before delegated chats.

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
