# Helios hub

The hub is Helios's authenticated loopback service. It persists shared project and
chat state, manages coding agent accounts and native runs, and coordinates work on
connected computers.

```text
Desktop → Hub → Codex app-server
              → Cursor or Antigravity ACP
              → SSH executor or device-owned hub
```

## Run the hub

Use Node.js 24 or newer on the hub. Helios requires **Codex CLI 0.171.0** for
managed Codex runs. The hub searches the shell path, common Node installation paths,
and macOS Codex and ChatGPT app bundles. Set `HELIOS_CODEX_BIN` to an absolute
executable path to use a specific installation. Helios checks that binary before
launch and reports a mismatch.

Tauri development mode starts and connects to the hub automatically. To run a
standalone hub from the repository root:

```sh
export HELIOS_HUB_TOKEN="$(openssl rand -hex 32)"
npm run hub
```

Paste the token into **Settings → Connections** in the desktop. The token stays
in the client's memory. The default listener is `127.0.0.1:1421`. Use
`npm run hub -- --data-dir /absolute/path` to select a data directory.

## Storage

The default directory is `~/.helios/hub`. It contains `state.sqlite`,
content-addressed files under `artifacts/`, and isolated managed account homes
under `accounts/`. Projects reference checkouts by path. Stop the hub before
backing up the whole directory, including SQLite sidecars. A separate SQLite
ownership lock permits one runtime per data directory and is released when the
process exits.

On first connection, the hub imports device conversations by identity. Existing
hub threads take precedence. The desktop keeps a recovery copy in webview storage
under `helios.workspace.pre-hub` and retains drafts and layout locally. Later
connections use the hub snapshot. Offline edits after the first import stay local.
A stale shared save fails and preserves the recovery copy. Reload the current
snapshot before making further shared edits.

## Accounts and source chats

- **Settings → Agents.** The hub detects `CODEX_HOME` or `~/.codex` and reuses
  its login in place as **Local Codex**. **Add a separate account** creates an
  isolated account home. Use **Sign in** for the device authorization flow, then
  **Check sign-in** to refresh available models. **Detect again** reruns discovery.
- **Account ownership.** Renaming changes the display label. Removing hides the
  account and stops its idle process while retaining native sessions and
  credentials. **Undo** restores that identity. Active or uncertain work must
  be resolved before removing an account or changing its login. Existing
  chats retain their account binding and surface an error if it is unavailable.
- **Settings → Imports.** Local Codex chats are linked to their original project
  directories as accounts become available. **Refresh chats** updates those
  links. The importer uses the native SQLite index when available and scans
  session records for older homes. It skips archived and internal worker chats
  and keeps native parent links for side chats.
- **SSH source chats.** Select a connected host, optionally specify its Codex home,
  and link up to 20 chats at a time to an existing Helios project. The source host
  and project execution host can differ. Helios stores provenance and reads the
  original transcript on demand. Linked chats are read-only because Helios cannot
  establish exclusive native ownership. A disconnected source retains its
  identity and reports unavailable history. Remote links cannot open in local Codex.

## Cursor and Antigravity

In **Settings → Agents**, choose the computer that owns the checkout. Helios
detects an installed Cursor CLI and can use one existing CLI login per computer.
Add a separate Cursor account with an API key to use another identity. Use
**Agent setup** to override the binary or set an absolute path using
`HELIOS_CURSOR_BIN` on the execution host.

Add an Antigravity account and choose **Install or update Antigravity**, or
select an existing Antigravity CLI 1.5.12 or later. A checksum-verified release
is activated after version and ACP validation. An explicit binary path or
`HELIOS_ANTIGRAVITY_BIN` takes precedence over the managed runtime. Antigravity
uses a private profile per account. Google account sign-in accepts the code
from the browser. Enterprise and Agent Platform settings use the selected
Google Cloud project and location. API keys are stored in Keychain or Linux
Secret Service. Agent Platform can also use the host's Application Default
Credentials.

Device-owned SSH hosts run the same adapters locally. Reconnect older hosts
in **Settings → Devices** to update their device hub before adding agents.
The local-account SSH executor uses the Codex protocol.

## Runs, participants, and recovery

[Runtime](runtime.ts) supervises one Codex app-server per account and runs ACP
turns in a supervised local CLI process. [The ACP client](acp.ts) owns stdio
framing and requests, and [the ACP agent](acpAgent.ts) handles sessions, models,
and capabilities. The first turn saves the participant's native thread ID before dispatch. Later turns resume
it. Codex Plan uses a read-only sandbox and Codex Build uses workspace-write.
ACP modes use the selected provider's permissions and hold the workspace
write lock, including Cursor Plan, Cursor Ask, and Antigravity `/plan`. Native
ACP questions and permissions are bound to their original run.
The desktop shows requests for command or file approval and answers to agent
questions. Run projections carry sequence numbers so reconnecting can catch up
from the last observed revision.

Sending the same run ID with the same request returns the existing receipt.
Dispatch is recorded before execution. A process failure after dispatch can mark
a run **uncertain**, which blocks conflicting work. Use **Stop** to interrupt an
active run. Use **Reconcile** after checking the native process and workspace
outcome for an uncertain run. Reconciliation preserves the saved thread and
releases the block when the runtime can verify the old turn is inactive.
Pending approvals from a dead process expire. The hub does not replay uncertain
runs or workspace mutations.

Add a participant from the composer to bind a separate account and native session
to the chat. A handoff carries up to 24,000 characters of attributed context
from the same project, including recent turns and a summary of Git changes.
The scoped [context bridge](contextMcp.ts) can read original messages and tool
output while a run is active. It also exposes the lead's assignment and team-status
operations and addressed peer messages. Received context is recorded as evidence
alongside the current request. Existing managed sessions retain their native
identity when the hub creates their default participant.

Use **Team** to assign work to a worker or send an addressed read-only peer message.
The scheduler permits up to three active runs and protects workspaces against
concurrent writers. Worker assignments use isolated worktrees where supported.
**Review result** shows the captured patch, including untracked and binary files.
**Integrate reviewed changes** applies the patch to the index of a clean destination
at the captured base revision. If the destination diverged, the worker checkout
remains available for manual integration.

## Connected computers

See [Work on a project across computers](../docs/device-workspaces.md) for setup.

- **Device-owned account.** In **Settings → Devices**, connect an existing Linux
  SSH host with a trusted host key. Helios packages its hub as JavaScript and
  runs it on the device with Git, compatible Codex, and a Node installation
  that supports `fetch` and `AbortSignal.timeout`. Python 3 is used for
  terminals and for SQLite when the device's Node lacks native SQLite.
  Device account credentials and native sessions stay on the device.
- **Local account with remote execution.** Choose **Use local account** in the
  device's agent settings to keep the native session on the hub. Start the
  compatible executor on the remote machine with
  `codex exec-server --listen ws://127.0.0.1:4222` and configure its loopback port
  in Helios. If it uses capability-token authentication, set the remote token
  file path. The hub reads the token into memory for the connection.
- **Routing.** A project mapping selects a checkout on each computer. Choosing a
  computer in the title bar selects the workbench target and the execution
  location for the next turn. For a device-owned account, Helios uses a
  participant tied to that device. Earlier runs keep their recorded locations.
  An unavailable device surfaces an error.
- **Reconnection.** The device service keeps running after SSH disconnects.
  After a device reboot, use **Check connection** on the host or **Retry check**
  for its agent runtime. Helios reuses the device's state under
  `~/.helios/devices/<coordinator-hub-id>/data`.
  Updates install a content-addressed release after active and uncertain work has
  been resolved. The coordinator reconnects to recorded run receipts on restart.
  Inspect interrupted Git and terminal operations before reconciling or restarting
  them. The hub stores saved SSH passwords in macOS Keychain or Linux Secret Service.

## Where things live

| Entry | Responsibility |
| --- | --- |
| [`server.ts`](server.ts) | Loopback HTTP entrypoint, request routing, and setup. |
| [`store.ts`](store.ts) | SQLite state, ownership lock, and artifacts. |
| [`runtime.ts`](runtime.ts), [`team.ts`](team.ts) | Managed runs, participants, and team coordination. |
| [`imports.ts`](imports.ts), [`remoteImports.ts`](remoteImports.ts) | Source chat discovery and access. |
| [`hosts.ts`](hosts.ts), [`devices.ts`](devices.ts) | SSH connections, device packaging, and device access. |

Use `npm run check:hub` for the hub's TypeScript check. When moving hub modules,
also check the remote import manifest, its compiled entry path, script URLs, and
the context bridge subprocess path. These references are used by packaged code.
