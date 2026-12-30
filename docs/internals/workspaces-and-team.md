# Workspaces and delegated chats

[Internals guide](README.md) · [User guide to delegation](../user/collaboration.md)

A stable project ID groups checkouts across computers. Files shows all registered roots and the active worktree. The desktop selects the execution checkout from the saved chat route, the model’s computer, or the project folders. Run admission verifies the resulting account and folder.

## Resolve the workspace

| Selection | Folder resolution |
| --- | --- |
| New or side chat on this computer | Use the chat’s most recent valid local checkout, or the project’s default local checkout. |
| New or side chat on a device | Use the chat’s most recent valid checkout on the device, or the project’s default there. If the device is unavailable, surface that route's error. |
| Open an existing chat | Resolve its recorded computer and checkout, including any chat or delegated worktree. |
| Choose another computer in a started top-level chat | Verify shared history, transfer the working checkout and adopt the verified destination worktree. A failed move keeps the original route. |

Changes groups the selected computer’s files by checkout. A file diff or index action uses the originating checkout. The Git menu chooses a repository independently for branch changes, commits, and pushes.

The device workbench pins a remote terminal session ID to its original host and directory. File tabs and qualified mentions also retain their computer and root as the execution selection changes. [Device workbench](../../hub/deviceWorkbench.ts) · [Routing example](architecture.md#example--work-on-the-same-repository)

## Admit a delegation

The parent stays in its own session and records each task’s receipt, transcript position, linked chat, and target route before dispatch. Continuing a finished, stopped, or failed task reuses the child’s chat and checkout, and its participant when the account is the same. The child can use the requested mapped folder, run a read-only review when its provider supports Plan, or use an isolated Git worktree for Build. Runtime admission protects the recorded physical folder. Following the child opens its working checkout and pins the first terminal there. Changes also includes the registered folders on that computer.

Each child settles independently. Parent admission counts every outstanding child, including children of an interrupted provider run. The delegation record stores the bounded result and parent continuation together. After launch the parent works independently, then ends its turn or waits for the specific receipt. Stopping the parent stops its children and holds their results until the user resumes it or sends another message, which discards them. The parent agent can also discard a delegation itself. If the originating provider turn has ended, its saved route resumes before queued user messages. The continuation ID derives from the task receipt ID, and its saved reply refers to the originating parent run. Restart reads the existing run receipt before deciding whether the continuation still needs dispatch. [Delegation scheduler](../../hub/delegations.ts)

## Recover an interrupted workspace operation

Worktree preparation checks that the checkout is clean and resolves its base commit before creation. A failure in either check ends the delegation with the original error. The device writes the operation ID and request digest just before creation. A completed receipt returns its stored result on an identical request. A receipt with no result means the effect needs inspection. The device blocks conflicting operations on that folder until the receipt is resolved.

If SSH fails during worktree preparation, inspect the original checkout and the retained worktree. Reconciliation records that the outcome was reviewed and leaves the checkout available for manual recovery. [Device operation receipts](../../hub/deviceService.ts)

Next, [read how run and workspace records are stored](orchestration-and-storage.md).
