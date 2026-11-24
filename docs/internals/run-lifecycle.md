# Run lifecycle

[Internals guide](README.md) · [Architecture and execution](architecture.md)

A run is the hub's record of one submission. The desktop can reconnect to that record while the provider works. The participant's native session continues across runs. A single run can also collect messages, tool activity, questions, and provider-reported background tasks.

## Admission and scheduling

The renderer submits a request to `POST /runs` with a run ID, thread ID, account-qualified model, prompt, mode, project directory, and execution selection. The hub resolves the participant and real working folder. For a mapped device, the project directory identifies the project and the mapping supplies the physical directory where tools will work.

Before launching a provider, the hub checks these boundaries.

| Boundary | What the hub checks |
| --- | --- |
| Submission identity | The same run ID and request digest return the existing runtime view. A changed request with the same ID is rejected. |
| Account and route | The account must be available on the selected route. Device-owned accounts use their owning device. New remote work uses an account on the destination computer. |
| Workspace | The chat must belong to the saved project. The runtime records the workspace roots and checks them for conflicting runs, direct project commands, remote workspace operations, and Team work. Ordinary Codex turns use the registered roots on the execution computer. Delegated turns reserve their assigned checkout. |
| Concurrency | Up to three active or uncertain runs per hub. The same participant and ordinary chat turn cannot overlap. Runs in separate worktrees can proceed independently when slots are available. |

A side chat and its direct parent can run together on the same checkout with their selected permissions. Device-owned runs use the coordinator’s chat identities to recognize that relationship. The scheduler also permits overlapping, enforceably read-only Plan turns in specific cases. Cursor and Antigravity native modes reserve the folder as writers because the provider owns their tool permissions. An uncertain run can continue occupying both a slot and its workspace reservation.

For example, two independent chats with different agents still compete for the same checkout when both want to edit locally. A delegated chat uses the same admission checks. Runs whose reserved roots do not overlap can proceed when slots are available. [Admission and adapters](../../hub/runtime.ts) · [Delegation scheduler](../../hub/delegations.ts)

## First dispatch and continuation

```mermaid
sequenceDiagram
    participant UI as Desktop
    participant H as Hub
    participant DB as SQLite
    participant A as Provider owning the session
    UI->>H: POST /runs with run ID and route
    H->>DB: Save starting run and command receipt
    H-->>UI: Starting run view
    H->>H: Build shared context and resolve workspace
    H->>A: Open or resume native session
    A-->>H: Native session ID
    H->>DB: Persist native binding and dispatch state
    H->>A: Submit the prompt
    A-->>H: Updates, questions, and final outcome
    H->>DB: Save run events and projections
    UI->>H: GET /runtime?after=lastSequence
    H-->>UI: Updated run views and current requests
```

This diagram shows local dispatch. On a device-owned route, the coordinating hub first records dispatch and calls the device with the same run ID. The device validates the checkout and session binding, saves an admission receipt, and runs the same local lifecycle against its own provider.

| Runtime | Continuation and update handling |
| --- | --- |
| Codex | A supervised app-server for the account starts or resumes the native thread. Each prompt sets the working directory, model, reasoning effort, and sandbox. A folder or model change on the same account and computer reuses the native thread. Turn and tool notifications update the run. |
| Cursor | An ACP process opens a new session or loads a known session through `session/load`. Replay from loading is kept out of the active turn. |
| Antigravity | An ACP process opens a new session or resumes it through `session/resume`. Runtime capability checks determine which modes, commands, attachments, and live follow-ups are available. |

The hub saves the native identity before sending the first prompt. If the provider cannot resume the saved identity, the turn surfaces the error. New prompts and quoted context are separate inputs. Some native commands receive only the command so the provider can interpret it correctly. [Provider adapters](../../hub/providerRuns.ts) · [ACP session handling](../../hub/acpAgent.ts)

## Approval routing

The hub associates each approval or question with its original run. For provider requests, it checks the response against the offered options and sends it to the owning process. On a device-owned route, the coordinator prefixes the approval identity with the host and forwards the answer to `/device/control` with the original device request ID. Codex Build defaults to Ask. Routine commands inside the workspace use native tools. Native escalations can offer a session grant or a specific command rule. Supported runtimes also offer Auto-review. For direct project commands, the coordinator owns the approval and shows the target computer and directory before dispatch.

For example, if a Cursor turn on **Dev Linux** asks for permission, changing the viewed computer to your Mac keeps the pending approval tied to the Linux run. If the original process has ended, the request expires. The hub will not send an answer to a replacement session. [Runtime answer handler](../../hub/runtime.ts) · [Device controls](../../hub/deviceService.ts)

## Queued follow-ups and child work

A queued follow-up saves the original participant, model, computer, and checkout. The hub checks those again when the preceding work completes. It waits when run capacity is full or a conflicting active run occupies the workspace. Acknowledging the queue entry and admitting its run happen in the same transaction. Stop, failure, uncertainty, or an unavailable original target can hold the follow-up for manual action. Live steering sends to the active run only when the provider and route expose that capability.

Provider-reported child activity is part of the parent run. On normal completion, ACP waits while reported children are still active, so finishing the response text alone does not release the checkout. A delegated child has a separate chat, run, and bound route. Its known outcome becomes an attributed result and schedules a parent follow-up. [Queue implementation](../../hub/queuedRuns.ts) · [Team worktree results](workspaces-and-team.md#capture-and-integrate-a-result)

## Disconnect and recovery

| What the hub knows | What it can do |
| --- | --- |
| Dispatch had not been recorded before the hub restarted | Mark the interrupted preparation as failed. |
| A local or executor run may have reached the provider | Mark it uncertain. Reconcile after verifying that the old runtime or native turn is inactive. |
| A device-owned run disconnected | Read the same device receipt and poll its run views on reconnect. The device can report an outcome produced while the desktop was offline. |
| A device confirms no native run was dispatched | Record failure. The user can choose whether to send a fresh turn. |

The coordinator retries reading device state with backoff. Recovery uses the original run ID throughout, and **Stop** targets the recorded execution owner. If the device recorded admission but never wrote a matching run, it reports interrupted admission and requires reconciliation. [Device polling](../../hub/deviceRuns.ts) · [Device admission](../../hub/deviceService.ts) · [Operator steps](../operations/hub-and-recovery.md#recover-a-run)

Next, [trace the context and history that reach the provider](context-and-history.md).
