# Delegate and review work

[User guide](README.md)

Choose how to collaborate based on whether agents need to edit files at the same time. A participant has its own conversation with its provider. A worktree gives a writer its own checkout.

| Situation | Use |
| --- | --- |
| Cursor inspects a bug, then Codex fixes it | Switch models after the first turn. Both can use the same checkout in sequence. |
| A peer checks how an API works while you keep the current task moving | Use **Team → Message peer** with a participant that supports enforced read-only access. |
| Two agents need to edit files independently | Assign work to workers with isolated worktrees. Review each result before integrating it. |
| You want to ask a separate question about a chat | Choose **Open side chat** to open a chat with its own native session and access to bounded parent context. Workspace restrictions still apply. |

[Provider switching](agents-and-chats.md#switch-agents-in-the-same-chat)

## Choose a place for the work

A direct turn keeps the work in the current chat. A side chat gives the question its own conversation and follows the parent chat's computer. A side chat can inspect the parent through the context bridge. When you send a writing turn there, it uses the selected checkout and waits for conflicting work to settle.

A Team assignment gives a worker its own Git checkout. Start with a fresh participant for that isolated workspace. A participant that already has a native session in the main checkout keeps its workspace, so use a new participant for the first isolated assignment. Repeated assignments can reuse the worker's recorded worktree and native session.

For example, if you want a second opinion on an error while an agent works, send a read-only peer question. If you need one agent to fix the API and another to edit the UI at the same time, give each writer its own worktree. Peer requests still wait when a writer owns the checkout they need to inspect.

## Example · Split a login fix and a UI change

1. Start a managed chat. The first participant is the lead.
2. Add a fresh participant for the isolated task and choose its account and model. Open **Team → Assign task**. For example, send “Fix token expiry handling in the login API. Keep the existing endpoint contract.”
3. Check the selected computer and destination checkout. An assignment waits for an ordinary active turn in that chat to finish. Eligible workers can then use separate worktrees in parallel.
4. Use **Follow active agent** to inspect a worker's actual directory. Use **This computer** or the named device to return to the intended project checkout.
5. When the worker finishes, use **Review result** to inspect its patch. Choose **Integrate reviewed changes** only when you want those changes applied to the destination's Git index.

```mermaid
flowchart LR
    P["Project checkout<br/>Recorded base"]
    P --> W1["Worker A worktree<br/>Login API"]
    P --> W2["Worker B worktree<br/>UI"]
    W1 --> R["Review each patch"]
    W2 --> R
    R --> D{"Destination clean<br/>and still at recorded base?"}
    D -- "Yes" --> I["Apply the approved patch to the index"]
    D -- "No" --> K["Keep the worker checkout for manual integration"]
```

The worker starts from a recorded commit. For example, suppose both workers start from commit `A` and the login patch is integrated first. Integrating that patch stages files in the destination. While those files are staged, the destination is dirty. After you commit, its head is now `B`. The second patch still expects clean commit `A`, so Helios retains its worker checkout for you to integrate manually.

The captured patch can include untracked and binary files. You can inspect it before applying it, and a successful integration leaves the changes staged for review or commit. When the worker and the destination are on different computers, the destination is the checkout chosen for integration when the assignment was created. Its base and clean-state checks still apply.

## Read-only consultation

A peer message is useful for a question like “Which code owns the refresh token?” The answer enters shared context, and the peer's turn uses Helios's read-only restrictions. When a provider cannot enforce those restrictions, use an ordinary sequential turn or assign editing work in an isolated worktree.

The hub admits up to three active or uncertain runs. A run with an uncertain outcome can keep its workspace reserved until you review and reconcile it. Assignments and repeated peer messages keep the worker's recorded execution location. [Hub scheduling and recovery](../../hub/README.md#runs-participants-and-recovery)

Next, [work across computers](../device-workspaces.md).
