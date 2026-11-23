# Orchestration and SQLite

[Internals guide](README.md)

The hub coordinates work across providers and computers. It stores a chat's visible conversation separately from the native sessions that agents resume. That lets one chat contain turns from different accounts while retaining the original provider identity behind each turn.

## Data model

```mermaid
erDiagram
    PROJECT ||--o{ HELIOS_THREAD : contains
    HELIOS_THREAD ||--o{ PARTICIPANT : has
    PARTICIPANT ||--o| PROVIDER_THREAD : binds
    HELIOS_THREAD ||--o{ RUN : records
    PARTICIPANT ||--o{ RUN : executes
    RUN ||--o| PROVIDER_SESSION : tracks
    HELIOS_THREAD ||--o{ TURN : displays
    RUN o|--|| TURN : produces
    TURN ||--o{ MESSAGE : contains
    TURN ||--o{ ACTIVITY : contains
    RUN ||--o{ RUNTIME_REQUEST : owns
    RUN ||--o{ QUEUED_FOLLOW_UP : precedes
```

The diagram shows the concepts. The table names below follow the SQLite schema. An older saved turn can belong to a chat without a managed run.

| Record | What it keeps | SQLite table |
| --- | --- | --- |
| Project | Its identity, local folder, registration, default Codex mode, and default model by computer. Remote checkouts are mapped separately. | `projects`, `device_workspaces` |
| Helios thread | Title, project, and selected model and chat metadata. | `threads` |
| Participant and provider thread | Agent identity in the chat, selected account, and the native thread ID after binding. | `participants`, `orchestration_provider_threads` |
| Run and provider session | Submission ID, state, recorded execution route, and provider and process references when present. | `runs`, `orchestration_provider_sessions` |
| Turn, message, activity | Turn metadata, the prompt, and ordered text and tool activity. Native runtime items also have their own records. | `orchestration_turns`, `orchestration_messages`, `orchestration_activity`, `orchestration_native_items` |
| Runtime request | A question or approval associated with its originating run. | `orchestration_requests` |
| Queued work and child activity | Durable follow-ups, linked delegated chats, and provider-reported children. | `orchestration_queue`, `delegations`, `orchestration_children` |
| Event and command receipt | A sequenced record of changes and a record that the hub accepted a given submission. | `orchestration_events`, `orchestration_receipts` |
| Source history | The source provider, host, account home, and native ID. Readable ACP transcripts can be cached as artifacts. | `imports`, `provider_source_transcripts` |

## What commits together

A **projection** is a table read for current state. The run row keeps the latest status and sequence. The event log records changes over time. The runtime opens an immediate transaction, updates the native binding when available, writes the run and transcript projections, and syncs approval records. On admission, that transaction also writes the command receipt and marks a matching queued follow-up dispatched.

The receipt stores the run ID, a digest of the request, and its initial result sequence. If the first response was lost, sending the same request with the same ID returns the existing runtime view. Reusing the ID with different content fails. On startup, the runtime loads its current run and transcript projections, then applies its restart rules to unfinished work. [Run persistence and startup](../../hub/runtime.ts) · [Projection code](../../hub/orchestrationStore.ts)

The user prompt is stored at position `-1`. Assistant text and tool activity share the non-negative position order within the turn. The reader merges those two sets of rows to recreate the timeline. For example, text at position `0`, a tool result at `1`, and a final answer at `2` reappear in that order after a restart. Streaming text can extend an existing row and record just the added suffix in its event payload. Event payloads over 64 KiB are stored as artifacts referenced by hash.

## Two streams

| Stream | Changes it records | How callers use it |
| --- | --- | --- |
| Workspace revision | Workspace saves and shared history changes in `events`, with workspace command receipts in `receipts`. | A workspace save supplies an expected revision. If another change has already advanced it, the hub reports a conflict and the desktop retains its recovery copy. |
| Orchestration sequence | Run and transcript updates, requests, queue changes, and child activity in `orchestration_events`. | The desktop polls `GET /runtime?after=…`, receiving current views for runs newer than that cursor plus the current requests and queue. |

For example, an agent can stream several text chunks while you change a project default. Those chunks advance its run sequence. Saving the default checks the workspace revision, which advances with the workspace save. That keeps streamed output from creating workspace save conflicts. [Workspace store](../../hub/store.ts) · [Desktop polling](../../src/features/Hub/client.ts)

## Example · One chat, three turns

These identifiers are illustrative. They show why the UI can keep a single timeline while switching providers.

| Run | Participant | Native thread | What the agent receives |
| --- | --- | --- | --- |
| `r1` | Cursor | `cursor-A` | The initial prompt to diagnose a login bug. |
| `r2` | Codex | `codex-B` | The fix request and attributed excerpts from the Cursor diagnosis. |
| `r3` | Cursor | `cursor-A` | A follow-up review request and relevant context from the Codex turn. |

The provider history stays in its native session. The rows for `r1` and `r3` both identify `cursor-A`. The rows for the shared chat can show the Codex turn between them. [Context and linked history](context-and-history.md)

Use this query on a backup opened read-only to trace a chat's run order and native IDs. Replace `your-thread-id` with the Helios thread ID. A run may have an empty native ID if it stopped before a provider session opened.

```sql
SELECT r.ordinal, r.id AS run_id, r.provider, r.status,
       s.account_id, s.computer_id, s.native_id
FROM runs AS r
LEFT JOIN orchestration_provider_sessions AS s ON s.run_id = r.id
WHERE r.thread_id = 'your-thread-id'
ORDER BY r.ordinal;
```

## Run lifecycle and interruption

```mermaid
stateDiagram-v2
    [*] --> Starting
    Starting --> Running: Dispatch recorded
    Starting --> Uncertain: Device dispatch was recorded and the outcome is unknown
    Starting --> Failed: Preparation fails
    Starting --> Interrupted: Stopped before dispatch
    Running --> Completed: Outcome confirmed
    Running --> Failed: Provider reports failure
    Running --> Interrupted: Stop confirmed
    Running --> Uncertain: Dispatch outcome cannot be verified
    Uncertain --> Completed: Device confirms original completion
    Uncertain --> Interrupted: Original work verified inactive
    Uncertain --> Failed: Device confirms no dispatch
```

On restart, a saved active run with a recorded dispatch becomes uncertain, while one still preparing becomes failed. A reconnecting device can also provide the still-running view of the original run. Recovery preserves the run ID and keeps matching work reserved while the outcome is uncertain. [Admission and recovery rules](run-lifecycle.md#disconnect-and-recovery)

## Database cutover

The hub holds an exclusive transaction in `runtime-owner.sqlite` for the lifetime of the store. When `state-v2.sqlite` has yet to be created, startup uses the following cutover.

1. Take a SQLite-consistent snapshot of `state.sqlite`, if present, into a temporary directory beside the target. A fresh install starts there with an empty database.
2. Create the new tables. Split saved turns out of chat rows and reconstruct managed turns from their run data. A turn already represented by a run is counted once. Copy existing participant bindings and write run receipts.
3. Verify the preserved row counts and the projected turn counts, then run SQLite integrity and foreign key checks before closing the temporary copy.
4. Rename the validated copy to `state-v2.sqlite`. Later startups open that database directly. The legacy database remains available at its pre-cutover state. Device-owned hubs follow the same procedure.

For example, if a legacy chat contains a saved copy of a turn also listed in `runs`, the migration uses the run to build that transcript turn. A saved turn without a run keeps its own position and history. [Migration code](../../hub/orchestrationDatabase.ts)

Next, [run the hub, back up the database, or recover an interrupted run](../operations/hub-and-recovery.md).
