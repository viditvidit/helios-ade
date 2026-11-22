# Internals guide

[Documentation home](../README.md)

Read in order to follow a request from the desktop to the agent, then back into the shared transcript. For a specific failure, use the reference table below to jump to the boundary that owns it.

1. [Architecture and execution](architecture.md). Learn where projects, credentials, file operations, and native sessions live.
2. [Run lifecycle](run-lifecycle.md). Trace the request through admission, dispatch, provider updates, approvals, and recovery on local and SSH routes.
3. [Context and linked history](context-and-history.md). See how a participant receives context, how the hub matches source chats, and what stays native.
4. [Workspaces and delegated chats](workspaces-and-team.md). Find where file operations run, how delegated work uses checkout locks, and how legacy patches are recovered.
5. [Orchestration and SQLite](orchestration-and-storage.md). Read the table relationships, atomic writes, sequence numbers, and migration path with an example you can inspect on a database copy.
6. [Hub operations](../operations/hub-and-recovery.md). Start the service, preserve its database and artifacts, and work through an uncertain result.

## Find the owner

| Symptom or question | Start with |
| --- | --- |
| Files belong to one computer and provider credentials belong to another | [Execution routes](architecture.md#example--three-ways-to-work-on-the-same-repository) |
| Send is blocked or a checkout is busy | [Admission and scheduling](run-lifecycle.md#admission-and-scheduling) |
| Stop, an approval, or reconnect must reach the original run | [Approval routing](run-lifecycle.md#approval-routing) · [Disconnect and recovery](run-lifecycle.md#disconnect-and-recovery) |
| A handoff missed details or history appeared twice | [Handoffs](context-and-history.md#handoffs) · [Source discovery](context-and-history.md#source-discovery) |
| A completed worker patch cannot be applied | [Capture and integrate a result](workspaces-and-team.md#capture-and-integrate-a-result) |
| A workspace save conflicts while a response is streaming | [Two streams](orchestration-and-storage.md#two-streams) |
| A run was interrupted during a hub restart or storage upgrade | [Run lifecycle and interruption](orchestration-and-storage.md#run-lifecycle-and-interruption) · [Database cutover](orchestration-and-storage.md#database-cutover) |

[Glossary](../../GLOSSARY.md) · [Renderer entry points](../../src/README.md) · [Hub reference](../../hub/README.md) · [Tauri reference](../../src-tauri/README.md)
