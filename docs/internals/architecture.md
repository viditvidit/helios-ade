# Architecture and execution

[Internals guide](README.md)

Helios has a desktop and a hub on your computer. The desktop renders chats and the workbench. The hub decides where to run a turn, tells the selected provider to start or resume its native conversation, and records what happens. A connected Linux computer can have its own hub service, account, and checkout.

```mermaid
flowchart TD
    UI["React desktop"]
    T["Tauri native commands"]
    H["Hub on this computer"]
    S[("SQLite and artifacts")]
    L["Local Codex, Cursor, or Antigravity"]
    D["Hub service on Linux"]
    R["Device-owned checkout and agent"]

    UI -->|"Local files, Git, and terminals"| T
    UI -->|"Chats, runs, and remote workbench requests"| H
    H --> S
    H -->|"Provider protocol"| L
    H -->|"Authenticated requests over SSH"| D
    D --> R
```

## Ownership

| Part | What it owns |
| --- | --- |
| React renderer | Chat and workbench views, local drafts, layout, and the selected computer. |
| Tauri | The app window and local workspace operations, including files, Git, terminal processes, and webviews. |
| Coordinating hub | Shared projects, chats, account selection, run admission, receipts, approvals, and device coordination. |
| Device hub | The remote machine's copy of the service, mapped workspace operations, and device-owned run records. |
| Provider runtime | The agent process, its credentials, native conversation, and the provider-specific operations it supports. |

Choosing a computer resolves the working checkout for the next turn, terminal, and preview. Changes reads all its project folders. The Git menu chooses its own repository. The Files tree and composer search every registered root. A project can group folders from different repositories. Each run retains its recorded route, and each checkout keeps its own branch and working-tree changes.

## Identities at each boundary

| Identity | Scope | Example |
| --- | --- | --- |
| Project and registered folder | One project groups folders identified by computer and directory. | Project `shop` can contain the frontend on a Mac and the backend on Linux. |
| Helios chat | A shared timeline within the project. | The chat titled “Fix login” is visible while you inspect either checkout. |
| Participant and account | The participant keeps its owning account and native conversation inside the chat. | A Cursor diagnosis and a Codex follow-up appear in the same chat with separate participant identities. |
| Run and turn | The run records a submission and execution route. Its turn is the prompt, reply, and activity shown in the chat. | A Linux run keeps its Linux account and directory after the workbench switches back to the Mac. |

The workbench uses Tauri for local files, Git reads, and terminals. The connected desktop sends Git mutations and device workspace operations through the hub. Agent turns use the selected account and checkout. Normal Codex turns resume the same account’s native session on the same computer and receive its registered project roots for native tools. The context bridge routes Codex project reads and commands to other computers. [Renderer entry points](../../src/README.md) · [Device workbench](../../hub/deviceWorkbench.ts) · [Direct project access](../../hub/README.md#direct-project-access)

## From Send to a running agent

1. The desktop sends a run ID with the chat, prompt, model, mode, and selected route. The hub resolves the account and participant, checks the real workspace, and admits the run when the scheduler permits it.
2. The hub records the intent and builds shared context. On a device-owned route, the device service also records admission and checks the original native binding and mapped directory.
3. The provider adapter starts or resumes the participant's native session. Helios records the binding and marks the run dispatched before the prompt goes out.
4. As the provider reacts, the hub updates the transcript, activity, and approval state. The desktop polls for newer run views by sequence. The coordinator polls the owning device to pick up remote work and requests.
5. When execution reaches a known terminal state, the hub records the outcome. If the outcome is uncertain, the workspace stays protected while the user inspects and reconciles it.

[Detailed run lifecycle](run-lifecycle.md)

## Example · Work on the same repository

Suppose the project maps to `/Users/you/Dev/shop` on a Mac and `/home/you/shop` on Linux.

| Selection | Where account and session live | Where native agent tools work |
| --- | --- | --- |
| **This computer** with Cursor | On the Mac, in the selected Cursor profile. | In `/Users/you/Dev/shop`. |
| **Linux** with its own agent account | On Linux, in the device-owned provider profile. | In `/home/you/shop`. |

These paths apply to new chats. Switching an existing top-level chat creates a new worktree on the selected computer. If either computer is unreachable, Helios keeps the chat on its original computer. [Device setup and routing](../device-workspaces.md)

## Where to read the code

| Topic | Entry point |
| --- | --- |
| Desktop shell and workspace | [Renderer guide](../../src/README.md) |
| Native desktop and local project tools | [Tauri guide](../../src-tauri/README.md) |
| HTTP routing and agent runs | [Hub server](../../hub/server.ts) and [runtime](../../hub/runtime.ts) |
| Codex and ACP dispatch, stop, and inactivity checks | [Provider run adapters](../../hub/providerRuns.ts) |
| Remote admission and reconnect | [Device service](../../hub/deviceService.ts) and [device run polling](../../hub/deviceRuns.ts) |

Next, [follow a turn from Send through provider dispatch](run-lifecycle.md).
