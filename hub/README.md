# Helios hub

The hub is Helios's authenticated loopback service. The run view supplies the recorded model and checkout to the sidebar. Workspace context captures the branch at turn start when Git provides one. It persists shared project and chat state, manages coding agent accounts and native runs, and coordinates work on connected computers.

```text
Desktop → Hub → Codex app-server
              → Cursor or Antigravity ACP
              → device-owned hub over SSH
```

## Run the hub

Use Node.js 24 or newer for a standalone hub. Codex CLI **0.160.0** and later are eligible for managed turns. The installed app-server determines which optional features are available. The hub searches the shell path, common Node installation paths, and macOS Codex and ChatGPT app bundles. Set `HELIOS_CODEX_BIN` to choose a specific executable.

The packaged macOS app starts its hub on port 1422 with state in `~/.helios/hub-alpha`. Tauri development mode uses port 1421 with state in `~/.helios/hub`. Both connect automatically. To run a standalone hub from the repository root:

```sh
export HELIOS_HUB_TOKEN="$(openssl rand -hex 32)"
npm run hub
```

For a standalone hub, paste the token into **Settings → Connections** if the app could not start its own hub. The token stays in the client's memory. The default listener is `127.0.0.1:1421`. Use `npm run hub -- --data-dir /absolute/path` to select a data directory.

## Storage

Editing or retrying a sent message records a replacement turn under the same managed chat ID. A retry can reuse the original attachments, including a message sent with attachments alone. The visible transcript and shared context keep the prefix before the replaced message. The hub opens a fresh native session for that revision and retains earlier run receipts for recovery.

Play requests a continuation of the chat’s latest interrupted turn through normal run admission. If the owning runtime confirms the original message stopped before dispatch, the hub sends its saved prompt and attachments. For a dispatched turn, it sends an internal continuation instruction. The renderer groups the new output beneath the original prompt.

Delegated chats may share an ID with their initial run. The workspace validator checks turn IDs for uniqueness across turns and checks chat IDs separately. Completed Codex turns save per-file line counts from the native turn diff when available. [ACP turn files](acpTurnFiles.ts) use bounded before-and-after text snapshots of the execution checkout to capture edits made through shell tools. Overlapping Helios runs skip the snapshot attribution. ACP edit receipts still supply file paths and available diff details.

The default directory for development and standalone hubs is `~/.helios/hub`. The hub stores shared state in `state-v2.sqlite`, content-addressed files under `artifacts/`, and managed account homes under `accounts/`. The exclusive SQLite ownership lock is acquired before opening or migrating shared state.

On first startup with an existing `state.sqlite`, the hub takes a consistent SQLite snapshot and migrates the copy. It checks integrity and record counts before activating the new file. The original database stays available for recovery. The files diverge after cutover. Stop the hub and back up the full data directory before rolling back. Use a separate data directory if running the parent branch after cutover. Device-owned hubs follow the same migration.

The [legacy upgrade](../docs/operations/hub-and-recovery.md#upgrade-a-legacy-workspace) backs up existing v2 databases before retiring Team and local-account SSH execution. It preserves historical records and stops on active or uncertain retired work.

The orchestration store separates thread metadata, turns, messages, activity, native provider bindings, runtime requests, and queued follow-ups. App events and command receipts commit alongside their projections. Workspace revisions remain separate from streaming run events.

On first connection, the hub imports device conversations by identity. Existing hub threads take precedence. Project names and folder registrations are saved together in the workspace snapshot. Each project keeps a stable ID and a host-qualified registration path for compatibility with saved runs. Removing a project hides its registration while preserving its folders and chats. When the first connection imports local data, the desktop keeps a recovery copy under `helios.workspace.pre-hub`. It keeps drafts and layouts locally. Later connections use the hub snapshot. Offline edits after the first import stay local. A stale shared save fails and preserves the recovery copy. Reload the current snapshot before making further shared edits.

Projects can share folders. Active projects have distinct folder sets, including checkouts created by device setup or linked to a device. On upgrade the hub copies existing project records with their IDs and verifies foreign-key references before committing the schema change. Use project IDs to address each project's chats and settings.

## Accounts and source chats

- **Settings → Agents.** The hub detects `CODEX_HOME` or `~/.codex` and reuses its login in place as **Local Codex**. **Add a separate account** creates an isolated account home by default. On **This computer**, enter an existing Codex home to use it in place. **Account location → Change location** is available for connections without native chats. The hub user needs read and write access to the home and access to the provider’s credential store. **Sign in** opens the provider link in the desktop browser. For another browser profile, use **Copy link**. Codex also offers **Use device code**. Helios checks completion and refreshes available models.
- **Account ownership.** Renaming changes the display label. Removing hides the account and stops its idle process while retaining native sessions and credentials. **Undo** restores that identity. Active or uncertain work must be resolved before removing an account or changing its login. Existing chats retain their account binding and surface an error if it is unavailable.
- **Settings → Projects → Agents.** The project snapshot stores the default Codex mode and an account-qualified model for each configured computer. New chats inherit these settings.
- **Settings → Imports.** Choose **Import chats** to link history from connected providers to added projects using the canonical checkout path or an explicit device mapping. Codex uses its native index and session records. Cursor and Antigravity history requires the CLI to advertise ACP session listing and transcript loading. ACP source chats open read-only and can seed a fresh Helios chat.
- **Reply to a linked local chat.** Open it on **This computer** and send a reply through the normal composer. You can choose a model from the original account before the first reply. The hub verifies the original account home, native thread, and project folder. It binds the existing thread to a participant and preserves the original display history in the hub. New turns resume that same native thread and appear in the same Helios chat. Use one client at a time for that thread.
- **SSH source chats.** Select a connected host, optionally specify its Codex home, and link up to 20 chats at a time to an existing Helios project. The source host and project execution host can differ. Helios stores provenance and reads the original transcript on demand. An SSH-linked chat can continue on the owning device after its account, native session, and mapped checkout are verified. If the source is unavailable, an explicitly selected participant can use its own session and the last available source transcript.

The saved chat effort carries through source continuation. The client sends the saved value when the model supports it and uses the model default otherwise.

## Cursor and Antigravity

In **Settings → Agents**, choose the computer that owns the checkout. Helios detects an installed Cursor CLI and can use one existing CLI login per computer. Add a separate Cursor account with an API key to use another identity. Use **Agent setup** to override the binary or set an absolute path using `HELIOS_CURSOR_BIN` on the execution host.

Helios detects an installed Antigravity CLI and can reuse an ACP-verified native login. Add a managed Antigravity account for a separate profile. Open **Settings → Updates** to check the managed Antigravity release for that computer and install it. A checksum-verified release is activated after version and ACP validation. An explicit binary path or `HELIOS_ANTIGRAVITY_BIN` takes precedence over the managed runtime. Managed Antigravity accounts use private profiles. Google account sign-in accepts the code from the browser. Enterprise and Agent Platform settings use the selected Google Cloud project and location. API keys are stored in Keychain or Linux Secret Service. Agent Platform can also use the host's Application Default Credentials.

Device-owned SSH hosts run the same adapters locally. For browser OAuth loopback redirects, the coordinator temporarily forwards the provider’s callback port over the existing SSH connection. The device keeps the resulting login. Apply device service updates in **Settings → Updates**.

**Settings → Updates** installs a verified Helios-managed executable on the device when a maintained build is offered. The existing installation and account homes stay in place. Device health reports open terminal IDs and starting folders. For older runtimes that report a terminal count, the coordinator inspects the paired service’s recognized terminal bridges over SSH. Terminal shutdown checks signal permissions before hanging up a shell and reports the folder and denied process when Linux blocks it. Resolve active or uncertain work and finish sign-in before updating.

## Runs, participants, and recovery

The authenticated `GET /usage/limits` endpoint reads quota windows from each account’s owning runtime. Codex uses the account’s app-server `account/rateLimits/read` request. Antigravity CLI 1.1.11 and later uses the read-only `/usage` JSON command in the account’s existing profile. Device hubs serve their own accounts through `GET /device/usage/limits`. Reconnect older devices to load the current service. Cursor accounts return a dashboard state.

The desktop first requests `/usage/limits?accounts=1` for the connection list without provider calls. It then requests individual quotas with `accountId`, allowing each account to render independently. The same filter is forwarded to device hubs. Codex supplies an opaque key derived from the signed-in user and ChatGPT workspace so multiple connections can share one usage row.

The hub shares run admission, recovery, approvals, and workspace protection across the Codex and ACP adapters. Each user-visible chat can retain several native threads. Queued follow-ups capture the model, mode, permissions, effort, service tier, computer, and checkout selected at submission. They wait for their originating response, its delegated continuations, and earlier messages in the queue. Steering a queued message requires compatible settings on the active turn. Withdrawing or deleting a pending follow-up links later waiting messages to its predecessor. They wait for a free run slot or a conflicting active run to finish. Stop or an uncertain outcome holds the queue until the user resumes or discards it. ACP-reported active children and background work remain correlated to the parent run.

The runtime lists pending requests in the order the hub received them. Device snapshots update existing requests in place so polling preserves that order.

Live follow-ups use the active run’s provider and computer. Codex CLI 0.171.0 and later use `turn/steer` with the expected native turn ID. Antigravity uses its advertised steering capability. Before dispatch, the owning runtime saves the steer with its transcript part and text offset. On startup, the hub recovers positions for older turns from their recorded transcript events when available. Steering a queued follow-up uses its saved text and checks the expected run and route. The hub removes it from the queue, reconnects its successors, and records the steer in one transaction before dispatch. Uncertain delivery stays visible for review.


[Runtime](runtime.ts) supervises one Codex app-server per account and runs ACP turns in a supervised local CLI process. [The ACP client](acp.ts) owns stdio framing and requests, and [the ACP agent](acpAgent.ts) handles sessions, models, and capabilities. The first turn saves the participant's native thread ID before dispatch. Later turns resume it. Codex Plan uses a read-only sandbox. Codex Build uses workspace-write with on-request approvals for **Ask**, native approval review for **Auto-review** on CLI 0.171.0 and newer, workspace-write without escalation for **Auto (sandboxed)**, or the native unrestricted sandbox setting for **Full access**. ACP modes use the selected provider's permissions and count as write-capable for checkout operations, including Cursor Plan, Cursor Ask, and Antigravity `/plan`. Native questions and approvals are bound to their original run. After an approved Cursor planning prompt finishes normally, the owning runtime switches that ACP session to Agent mode and sends the accepted plan for implementation. Both prompts share the run receipt and checkout lock. Build · Ask and Auto-review enable Codex’s scoped permission tool on CLI 0.171.0 and newer. For a scoped request, the owning runtime returns the requested access with turn scope on acceptance and an empty grant on decline. The hub records Codex and ACP approval decisions in the request history and projects them into Work details through [approval activity](approvalActivity.ts). The [shared approval summary](../src/shared/approvalDetails.ts) extracts Cursor and Antigravity commands, actions, and reported paths for the card and Work details. SSH devices send the same activity back to the coordinator. Run projections carry sequence numbers so reconnecting can catch up from the last observed revision. Turn projections retain native tool-call IDs and optional action kinds and targets. Codex uses command actions, changed paths, and web search events. The ACP adapter merges tool updates by ID and retains reported locations and targets across status-only updates. Live and saved turns use the same transcript fields.

[Chat attachments](chatAttachments.ts) use content-addressed artifacts. Runs and snapshots retain attachment metadata. The runtime supplies text as a prompt block and images as native input when supported. For a device-owned account the coordinator passes the selected artifacts in the turn admission request and the device verifies their digests before dispatch. If the device catalog is incompatible, open **Settings → Updates** before using attachments or explicit Codex Build permissions there.

The `/side` composer command creates a separate chat with its own participant and native session. On its first turn the hub includes bounded excerpts from the parent. The hub reads saved parent turns from the orchestration store and combines them with available source history and runtime turns. The context bridge can retrieve the parent’s transcript on demand. The hub admits each side-chat turn on the computer and checkout chosen in its composer. Independent chats in the same project can run together on a shared checkout with their selected permissions. The side-chat context directs the agent to make workspace changes only when explicitly requested there. Uncertain runs, checkout operations, and delegated runs keep their reservations. Device-owned runs carry the coordinator’s shared project identity. Update the paired runtime to use the same admission rules there.

ACP command advertisements belong to the account or native session that supplied them. An empty session advertisement clears that session’s advertised commands. The composer also offers Antigravity’s native `/plan`, which the hub recognizes even if the provider omits it from the list. The hub sends recognized native commands as plain command text with their arguments and leaves shared context pending.

Composer goals, compaction, and review use native Codex commands through the same admission and receipt flow as prompts. A persistent goal holds its run slot between Codex turns. Stop pauses it before interrupting any active turn. Skills are listed from the selected account and checkout. The hub resolves selected skills and typed slash names against that catalog, sends each matching skill once, and saves its name with the turn for display. These commands and skill discovery are available on the hub computer and for device-owned accounts. Reconnect a device in Settings → Devices to install the current service before using them there.

Sending the same run ID with the same request returns the existing receipt. Dispatch is recorded before execution. A process failure after dispatch can mark a run **uncertain**, which blocks conflicting work. On startup, the owning hub automatically attempts reconciliation for uncertain local runs with the same inactivity check used by **Reconcile**. A verified inactive run releases its reservation and retains its transcript. An expired Cursor plan approval leaves the saved plan available to open. Work the hub cannot verify remains available for manual reconciliation. Use **Stop** for a live turn. The hub does not replay uncertain runs or workspace mutations.

Handoff labels use the previous dispatched turn’s recorded provider and participant. The hub also corrects legacy provider labels when loading saved turns.

A chat reuses the most recent compatible Codex native thread for its account and computer. Each turn sets its working directory, model, and reasoning effort. A resumed thread receives unseen shared messages and changed workspace context. Managed replies retain the model and effort recorded in their run request. A handoff carries up to 24,000 characters of attributed context from the same project, including recent turns and a summary of Git changes. The scoped [context bridge](contextMcp.ts) can read original messages and tool output while a run is active. It also exposes delegated task launch and status. Received context is recorded as evidence alongside the current request. Existing managed sessions retain their native identity when the hub creates their default participant.

Completed Codex turns retain their reported file counts and per-file diff artifacts. The renderer requests a patch when a file opens. For a device-owned turn, the hub can retrieve the patch from its owning device and cache it by content hash. Older replies use the provider’s saved edit records when available.


## Direct project access

[Project access](projectAccess.ts) identifies each registered computer and folder in the shared turn context for Codex, Cursor, and Antigravity. Normal Codex runs receive the registered folders on the execution computer as native workspace roots. The hub persists these roots and checks them for write conflicts, including for device-owned runs. Delegated runs keep their assigned checkout. Codex project bridge tools accept only another computer. ACP agents can also use the bridge when native tools cannot reach a registered folder. The hub checks the folder against the active run’s project and the owning computer checks relative paths. Device-owned turns use the same coordinator bridge to reach local or other SSH folders.

SSH file and folder mentions use [the remote workspace helper](remoteWorkspace.mjs). It skips hidden and Git-ignored paths before descending, and returns folder and file matches separately within the search limit.

[`helios_project_exec`](projectOperations.ts) runs one command on the folder’s computer. [The command runner](projectCommandRunner.ts) uses standalone Codex app-server execution with an isolated configuration, project-scoped filesystem access, and disabled networking. Install Codex CLI 0.171.0 or later on each command target, including for a Cursor- or Antigravity-led turn. The device runner uses the service’s Node runtime for npm launchers. On Linux it lets Bubblewrap read the native Codex executable and gives direct `git status` commands disposable Git LFS storage. The runner opens no model session and needs no provider credentials. Commands have a 40-second execution limit. Read-only Plan and ACP Ask or Plan can inspect folders. Codex Ask, Auto-review, and write-capable ACP modes use the chat’s approval card for cross-computer commands. Codex Auto and Full use the same target sandbox without another prompt.

The coordinator and target save command receipts before dispatch. Stop cancels the requesting turn’s active commands. Desktop Git actions also reserve their checkout on the owning computer. Local actions reserve the Git worktree when a project folder is a subdirectory. Queued and delegated turns wait for an active Git action. The hub saves a confirmed Git error before releasing the reservation and returns the saved outcome for a repeated request ID. A push with an unconfirmed destination stays pending for inspection. If the helper or connection ends without confirming the outcome, inspect the checkout and acknowledge the operation in **Settings → Devices**. [Workspace operation receipts](hosts.ts)

An agent performing branch creation, staging, commits, or pushes uses native tools on the target computer. A normal Codex Build turn can use Git in each registered folder on that computer. Explicit desktop Git actions use the workspace operation path.

## Delegated chats

Ask the current agent to involve another agent. A computer mention in the message supplies the target ID. [Delegations](delegations.ts) saves a linked child chat and its launch receipt before normal run admission. Delegation discovery reports each target model’s supported reasoning levels and default. The agent can pass a requested reasoning effort with the child’s model. Each delegated request has a separate receipt and run. Follow-up requests can reuse a completed child’s participant, native session, and checkout. The agent can specify the destination folder and use read-only Plan on a compatible review account. Build tasks can use the selected checkout or a requested worktree. The hub saves the settlement time and result. The launch returns a receipt so the parent can continue independent work. The status tool accepts `waitForTaskId` to collect the result in the originating turn. The hub confirms delivery from the receipt in that turn’s recorded tool output. A lost reply leaves the result available for continuation. If that turn ends first, the hub resumes on the saved parent route with the original request, its steering, and the child’s result. The parent response spans these provider runs. New user turns wait for all active children, even if their originating run was interrupted. Queued messages wait for the parent’s result handling. A held result keeps queued successors of that response on hold. Pausing from a waiting parent holds the child’s result and the parent’s queue before the hub requests the child interrupt. Resuming the held result uses the saved parent route. A continuation also stays held when that route needs attention. [Delegation guide](../docs/user/collaboration.md)

## Connected computers

See [Work on a project across computers](../docs/device-workspaces.md) for setup.

[Hub service packaging](remotePackage.ts) is shared by the SSH installer and the macOS build. The release includes the JavaScript hub, its shared modules, and the `diff` runtime dependency and license. Devices load the shipped files using their own Node installation.

[Device GitHub sign-in](deviceGithub.ts) uses the saved SSH connection to run GitHub CLI under the device’s SSH user. The hub returns the account name or one-time verification code to Settings. GitHub CLI stores credentials and configures HTTPS Git on the device.

- **Device-owned account.** In **Settings → Devices**, connect an existing Linux SSH host with a trusted host key. Helios packages its hub as JavaScript and runs it on the device with Git and a Node installation that supports `fetch` and `AbortSignal.timeout`. Python 3 is used for terminals and for SQLite when the device's Node lacks native SQLite. Device account credentials and native sessions stay on the device.
- **Routing.** A project can register multiple folders on local and remote computers. The desktop sends the execution computer and directory for each turn. **Follow active agent** uses the participant’s route. The hub validates the selected folder against the project and runs device-owned accounts on their device. Earlier runs keep their recorded locations. An unavailable device surfaces an error.
- **Reconnection.** The device service keeps running after SSH disconnects. After a device reboot, use **Check connection** on the host or **Retry check** for its agent runtime. Helios reuses the device's state under `~/.helios/devices/<coordinator-hub-id>/data`. Discovery checks the running release against the hub bundle. **Settings → Updates** installs that release on request. Closing the desktop leaves device terminals with this service. A confirmed **Stop processes and update** interrupts active agent runs and terminates shells and jobs owned by the paired service. The SSH installer recognizes terminal bridges in older running releases. The device checks its open terminals, runs, sign-ins, managed installations and workspace operations again before shutdown. The coordinator reconnects to recorded run receipts on restart. Inspect interrupted Git and terminal operations before reconciling or restarting them. The hub stores saved SSH passwords in macOS Keychain or Linux Secret Service.

## GitHub workspace

[GitHub requests](github.ts) validate each inbox, item, and commit route against its checkout’s remotes. The coordinator runs requests locally or relays them to the paired device. The owning service reads the active CLI token through `gh`, verifies the signed-in account and calls GitHub. The token stays on that computer. Reads use a short in-memory cache scoped to the active credential. Manual refresh bypasses the read cache. [Inbox and commit reads](githubReads.ts) fetch review status in batches and return paginated commit file patches. Rows stay available if their review status cannot be fetched. The owning service records write receipts before sending mutations. A merge includes the reviewed head SHA in GitHub’s merge request.

[GitHub worktrees](githubWorktrees.ts) save the project, source checkout, device and worktree on first send. GitHub-linked worktree chats run with that checkout as their workspace root. The source checkout’s uncommitted changes stay in place. Uncertain preparations retain their operation identity for recovery in **Settings → Devices**. PR creation uses the existing checkout locks for pushing the selected commit.

[PR watches](githubWatches.ts) store the GitHub scope, prompt, selected events, and execution route in SQLite. The coordinator checks the PR periodically through the owning device. It saves the event and its run ID together before normal run admission. After a restart, an existing receipt settles the occurrence. GitHub discussion arrives as quoted context. The saved route supplies the agent account, model, checkout, and permission mode. [Using GitHub in Helios](../src/features/GitHub/README.md)

## Project preview tunnels

Paired Linux devices [discover TCP listeners](previewDiscovery.ts) owned by Helios terminals or agent runs. The coordinator polls paired project computers and starts one loopback-bound [SSH preview forward](previewForward.ts) per device and port. It prefers the original port, releases automatic forwards when their listeners disappear, and recovers after SSH reconnects. Opening a remote localhost URL can also create a forward on demand. Discovery can correct the remote loopback address of an existing forward, including when the server listens only on IPv6.

Explicit preview sharing is configured separately. The coordinator owns session-scoped port watches for mapped devices. A project watch connects a selected development port to a loopback port on the other computer over SSH. Local-to-device watches use remote stream-local forwarding and a device-side Node listener. Closing the settings panel leaves watches running. Stopping a watch or stopping the hub releases its SSH process. [Usage and examples](../features.md#preview-tunnels-for-cross-device-testing)

## Where things live

| Entry | Responsibility |
| --- | --- |
| [`server.ts`](server.ts) | Loopback HTTP entrypoint, request routing, and setup. |
| [`store.ts`](store.ts) | SQLite state, ownership lock, and artifacts. |
| [`runtime.ts`](runtime.ts), [`delegations.ts`](delegations.ts) | Managed runs, native bindings, and delegated chats. |
| [`imports.ts`](imports.ts), [`remoteImports.ts`](remoteImports.ts) | Source chat discovery and access. |
| [`hosts.ts`](hosts.ts), [`devices.ts`](devices.ts) | SSH connections, device packaging, and device access. |

Use `npm run check:hub` for the hub's TypeScript check. When moving hub modules, also check the remote import manifest, its compiled entry path, script URLs, and the context bridge subprocess path. These references are used by packaged code.
