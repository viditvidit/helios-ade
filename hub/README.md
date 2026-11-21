# Codex runtime

The hub requires Node.js 24 and **Codex CLI 0.171.0**. Other CLI versions are
rejected before launching an app-server. `HELIOS_CODEX_BIN` optionally selects an
absolute executable path. The protocol was inspected using this version's
`app-server generate-json-schema --experimental` output; no live agent turn has
been exercised as part of this implementation.

Open **Settings → Agent** to connect to the hub. The workspace remains available
for local drafting before connecting; setup does not occupy the workspace header.
After connecting, Helios automatically looks for Codex on the hub's `PATH`, in
shell and nvm installation paths, macOS Codex/ChatGPT app bundles, or at `HELIOS_CODEX_BIN` when configured.
An explicit binary override never falls back to another installation. Compatibility
is checked before an app-server starts. Discovery tries other installed candidates
when the first is incompatible, while keeping the exact pinned Codex version.
Shell lookup and version probes have deadlines; account/model inspection has a
20-second budget and does not terminate active turns when a read times out.
**Detect again** refreshes detection and login. The spinner only appears during
an actual request. A failed request or incompatible hub response becomes an error,
not an indefinite “Checking” badge. Restart an outdated hub before retrying.

If `CODEX_HOME` (or `~/.codex` by default) exists, its canonical location is registered
once as **Local Codex**. Helios reads the account through Codex's app-server and reuses
its login in place: credentials are never copied into Helios. Existing chats are not
imported or resumed by detection. The detected home must remain available for its
sessions. Detection currently supports Codex; Cursor and Antigravity remain planned.

**Add a separate account** creates an isolated `accounts/<id>` directory under the
hub data directory. **Sign in** displays a device authorization URL and code in
Settings. Complete that flow in your browser, then **Check sign-in** to load models.
**Runner default** uses the detected account's reported default model when available,
or the first available managed account. Existing threads retain their account;
an unavailable account never silently falls back to another account.

**Remove** hides an account and stops its idle managed process. Its native files,
credentials, saved runs, and session bindings remain intact. Automatic detection
cannot re-add it; **Undo** after removal explicitly re-enables the same account identity. Settings
does not show a removed-account history. **Rename** changes the display name in
Settings and the model picker without changing native identity. Removal is blocked while the account has active or uncertain work.

Detection was compared with Atom's `coding/discovery.py` and `coding/process.py`,
[T3's shell environment restoration](https://github.com/pingdotgg/t3code/blob/main/apps/server/src/os-jank.ts),
and [Orca's executable resolution](https://github.com/stablyai/orca/blob/main/src/main/ipc/command-path/command-path-resolver.ts).
The Codex, Cursor, Antigravity, and OpenCode marks are from [SVGL](https://github.com/pheralb/svgl/blob/main/static/library/codex_light.svg),
with its MIT notice in `public/third-party-notices.txt`.

The hub supervises one Codex app-server process per account over stdio. New native
thread IDs are persisted before a turn is dispatched; later prompts resume that
exact ID. Plan turns use a read-only sandbox; build turns use workspace-write.
Both route approval requests to the user. Command and file approvals expose
**Allow once**, **Decline**, and **Cancel turn**. Question requests provide input
fields and suggested answers. Unsupported provider requests are rejected rather
than approved implicitly.

Run intent is saved before dispatch. Reusing the same run ID with the same request
returns its saved state, and a different request with that ID is rejected. The
UI receives durable, sequence-addressed run projections by polling once per second;
reconnecting catches up without resubmitting prompts. Native transcript data is
owned by the hub, independently of client workspace saves. Large raw events use
the content-addressed artifact store. Provider-side omissions cannot be recovered.

Closing a desktop leaves the hub's processes running. **Stop** sends a native
turn interrupt; it may need to be retried while Codex is still starting a turn.
The hub permits at most three active runs and one writer per local workspace.
Separate workspaces can run concurrently, including under the same account.

A process failure or hub restart after dispatch marks unfinished work **uncertain**.
It is never automatically retried. **Reconcile** checks that the old process has
exited and the native thread is inactive before releasing the block. It preserves
the native conversation, but may leave an incomplete displayed transcript; inspect
workspace changes before continuing. If an old process survived a hub crash, stop
it on the hub first. Pending approvals from a dead process are not replayed.

Only one hub runtime can own a data directory at a time. Its separate SQLite
ownership lock is automatically released by the OS after a crash. Graceful hub
shutdown terminates its managed process groups and marks affected runs for
reconciliation. This does not promise exactly-once external side effects.

Execution is currently local; sequential participant handoffs are described below.
Remote hosts and isolated worker worktrees remain later phases. Account login changes
are blocked while that account has active or uncertain runs.

Validation commands (compilation only):

```sh
npm run check:hub
npm run build
```

## Local Codex chats

Settings → Agent automatically lists local chats when Codex connections become
available. Discovery reads Codex's SQLite index in read-only mode, using its chat
names and excluding archived chats and internal worker/guardian sessions. Older
homes without that index fall back to scanning `sessions` files.
Chat references are linked in batches of 20 to their original project directories;
existing Helios project mappings are preserved. Unavailable folders are skipped.
**Refresh chats** updates names and removes stale links after a complete listing.

Helios stores only native IDs, account provenance, and sidebar metadata for these
chats. Opening a chat or refocusing the window reads its original transcript through
the hub; messages stay in view memory and are not persisted in workspace saves.
No transcript archive is created or downloaded. Paginated history follows saved
segment boundaries and reads records incrementally without file-size, total-history,
or segment-count cutoffs. Tool output is retained without reader truncation.
Side chats exclude inherited parent messages.
Injected AGENTS instructions, environment context, and side-conversation boundaries
are excluded from displayed user messages. System/developer records are not rendered.
Native completed items supply compact tool summaries. Progress, reasoning summaries,
and tools share a collapsed work section; final replies remain visible. Older transcripts without a
complete native item stream retain their message fallback. Side chats use Codex's
parent links, appear in their parent's side-chat list, and open in the right pane.
Refresh chats after upgrading to populate existing links. File references are displayed as filename chips;
attachment paths are not read or fetched by the message renderer.

Managed Helios conversations still persist in the hub. Device storage keeps metadata,
drafts, and layout after a successful hub save. Existing legacy archive artifacts
are not deleted by this change, but they are no longer created or used for viewing.
Project mapping and provenance commit atomically with a durable event; conflicting
workspace revisions abort the update. Source files and credentials are untouched.

Local Codex chats remain **read only**: the native Codex store does not provide a
verified exclusive ownership lease through this reader. Helios blocks
execution for linked IDs, rather than silently creating or resuming a native
conversation. Native continuation remains unavailable until ownership can be
established. Discovery starts no Codex runtime. Antigravity, Cursor, OpenCode,
and remote-store import remain outside this phase.

## Shared context and sequential participants (Phase 4)

Managed chats have a **Participant** selector above the composer. **Add participant**
creates a named, account-bound participant without launching an agent. Sending its
first prompt creates its own native Codex session; selecting it again resumes that
same session. Its model picker is restricted to its account. Existing native bindings
migrate to a default Codex participant without changing native IDs. Accounts are still
configured in Settings. Linked source chats remain read-only.

The hub stores participant bindings separately from workspace snapshots. Each run and
approval includes participant identity. The selected participant is saved with the
chat; timeline entries identify the author and record transitions. The existing
one-writer-per-canonical-workspace guard also blocks handoffs during active approvals
or uncertain work. Stop can cancel preparation before turn dispatch.

Shared context uses an append-only journal of original managed messages and tool
output. Before dispatch, the hub assembles at most 24,000 characters of attributed
context: an original-objective excerpt, unseen peer turns (or full-history candidates
for a new session), omission notices, and bounded Git HEAD/status/diff-stat metadata.
Selection is deterministic, with recent turns prioritized; it does not run an extra
summarization model or ask the user to edit a handoff. This is a context snapshot,
not a workspace checkpoint or a guarantee that external processes cannot change files.
The context packet, target participant, covered position and delivery status are saved
in the run before dispatch. Acknowledgment and the participant cursor commit together.
An uncertain dispatch is never replayed automatically.

A required per-session MCP bridge exposes only `helios_context_read`. It lists original
items in pages of 20 and reads long messages/tool output in 12,000-character chunks.
Its scoped token works only while that participant has active, non-uncertain work;
it cannot authenticate any other hub endpoint. Tokens remain stable for a loaded
participant's MCP process and are replaced on hub restart. The bridge uses the hub's
Node executable and is configured on native start/resume, including migrated sessions.
Its files must be deployed alongside the hub.

The reader can also access linked Codex chats in the same project through their
original store. It reports missing sources and does not persist copies of imported
transcripts. Native source credentials are not copied. Received history is marked as
quoted evidence, separate from the current user request.

New interfaces: `GET /participants?threadId=…`, idempotent `POST /participants`, optional
`participantId` on `/runs`, and scoped `POST /context/read` for the MCP bridge. The
existing runtime event stream carries preparation and delivery status. Old clients
without participant selection continue to address the default participant. Deploy
hub and UI together; do not downgrade the runtime after creating additional sessions.

Compilation/static validation only: `npm run check:hub`, `npm run build`, `node --check`
on the new hub modules, and `git diff --check`. No live agent turns, runtime tests,
or browser interactions were run for this phase. Parallel workers, worktree isolation,
automatic peer wakeups, native imported-session adoption and machine moves remain later
phases.

## Lead/worker assignments (Phase 5)

The first participant leads the chat. Open **Team** to assign a task to another
participant, or let the lead call `helios_assign_task`; `helios_team_status` returns
participants and durable receipts. Workers start in dedicated detached Git worktrees.
A participant already bound to the project cannot silently become an isolated worker;
add a new participant. Existing contributor worktrees are retained and never reset.
Commit or stash changes before reusing one.

Assignments persist before preparation and dispatch. The scheduler permits three
active runs, queues excess work, supports targeted cancellation, and records terminal
results. Results include tracked, untracked and binary changes through a temporary
Git index, leaving worker staging untouched. Ignored files are not included.
**Review result** displays the captured patch; **Integrate reviewed changes** applies
it to the project's index only when the project is clean and still at the recorded
base revision. Integration is serialized. Conflicting/stale revisions need manual
integration from the retained workspace. No automatic commit or workspace deletion
occurs. An interrupted workspace operation requires explicit reconciliation.

The scoped MCP bridge now also permits bounded lead assignments and team status.
It cannot integrate results, execute arbitrary hub commands or assign as another
participant. UI uses the existing dialog, select, button, badge and typography system.
Compilation/build checks only; no live agent turns or tests were run for this phase.

## Explicit peer participation (Phase 6)

**Team → Message peer** sends a durable, explicitly addressed message. Agents can
call `helios_message_peer`; the scoped caller identity supplies the author, never
agent-provided impersonation fields. Peer replies are read-only. Build assignments
continue to use isolated contributor worktrees. Read-only peers can run concurrently;
a participant never receives two simultaneous native turns. Pending messages wait
behind workspace writers and the concurrency limit. Unaddressed composer prompts
use the selected participant, defaulting to the lead rather than the latest replier.

The assignment journal also records peer sender, recipient, root exchange and depth.
Retries with the same identity return the existing receipt. Agent follow-ups are
limited to three hops and twelve messages per root exchange. Team status exposes
receipts/results and the shared context reader exposes the attributed replies.
The timeline labels peer senders. Cancellation targets the individual run, and hub
recovery never redispatches uncertain work. No automatic broadcast or reply loop is
introduced. Compilation/static checks only; no live multi-agent runs or tests.

## SSH execution hosts (Phase 7)

In Settings → Agent → Execution hosts, add an existing Linux SSH alias or
`user@host`, the absolute Node/Codex executables, and the executor's loopback port.
The hub uses your existing SSH configuration with batch authentication and strict
host-key checking. The remote machine uses its own Node (with fetch and AbortSignal.timeout), Python 3 and Codex 0.171.0. Its Node version does not need to match the hub.
Start `codex exec-server --listen ws://127.0.0.1:4222` on that machine first. If
using capability-token authentication, enter its remote token-file path; the token
is read into memory for the executor connection and is not persisted by Helios.
“SSH verified” checks the machine and CLI; executor readiness is checked before a
turn is dispatched.

Map a project to its remote directory before executing any of its agents. The
local project directory remains its desktop identity; file reads, search, changes,
Git actions, terminals and loopback previews use the remote workspace. The native
Codex session remains on the hub and each turn explicitly selects the verified
remote environment. Remote contributor worktrees are not yet supported; use
sequential participants or read-only peers on SSH workspaces. Moving existing
sessions or copying workspace contents is outside this phase.

SSH loss never starts local execution. Interrupted Git operations remain pending
until you inspect the remote outcome and acknowledge it in Settings. They are not
repeated automatically. After a hub restart, interrupted terminals require an
explicit Restart after inspecting remote processes; shell commands are not
replayed. Preview URLs must be loopback HTTP(S) URLs and use SSH forwarding.

Validation used TypeScript, the renderer production build, Node syntax checks,
and Python AST parsing. No tests or live SSH execution were run.

## Codex sources on SSH computers (Phase 8)

Settings → Agent → Codex chats on another computer discovers an account home on
an existing SSH host. Leave the path blank to resolve that computer's CODEX_HOME
or ~/.codex. Discovery does not start Codex. Select up to 20 chats and map them to
an existing Helios project; add a project from the sidebar first if needed. This
mapping does not move code or change the project's execution host.

Links use provider, host identity, canonical account home and native chat ID.
Linking again refreshes the same chat. Selected transcripts are checked before
links are committed. The hub stores provenance and metadata, then reads messages
from the source when you open a chat. The same Codex parser runs remotely in a
temporary directory containing adapter code only; it removes that code afterward.
It never copies native account stores or credentials. Embedded images and raster
images within the original project can be read; unavailable attachments and parser
gaps are disclosed. Remote file mentions do not open similarly named local files.

Remote source chats are **history only**: this adapter cannot establish exclusive
ownership against other Codex clients. It therefore exposes no native resume or
local “Open in Codex” action. A missing or disconnected source is shown as source
unavailable, retains its original identity, and never becomes a replacement local
conversation. Source and project computers can be different. Parent/side-chat
relationships are scoped to the same source host and account home.

Validation used targeted hub/renderer TypeScript, a production build and Node
syntax checks. No tests, live SSH source reads or native adoption were run. Native
attachment needs a source-side ownership protocol before it can be enabled.

## Device-owned accounts and sessions

Settings → Devices now connects a persistent Helios runtime on an existing SSH
computer. New connections deploy the dependency-free hub under
`~/.helios/devices/<coordinator-hub-id>/releases/<content-hash>` and keep its SQLite
state in `data/`. Node with fetch and AbortSignal.timeout, Git, and compatible Codex (currently 0.171.0) must be
available there; Python 3 is needed for its terminal. SSH host keys must already
be trusted. Setup reuses the existing service, validates its identity, and only
updates it after active runs, terminals, and uncertain workspace operations have
been resolved. The service survives an SSH/client disconnect. After a device
reboot, Reconnect agents restarts it; automatic OS startup is not installed.

The device detects its own Codex home. Provider credentials are neither copied
from the hub nor returned in the catalog. A separate pairing token authenticates
Helios over an SSH-forwarded loopback HTTP connection. Device accounts and models
include a stable host-qualified identity; they can be renamed, signed in, removed,
and selected alongside accounts on the hub. Removing an account keeps its native
state. A device with native connections cannot be removed accidentally.

Map a project’s existing checkout, then add a chat participant using that device’s
account. The account selector labels its owner. A participant keeps its native
session on that device; selecting another device/account creates an explicit
participant handoff with shared context. Files, Git operations, terminal sessions,
and loopback previews follow the selected participant, including worker worktrees.
There is no fallback to another machine or account when a device is unavailable.

Choosing a computer in the title bar selects its project folder for both the workbench and the next chat turn. The account setting in Devices applies to projects on that computer. **Use local account** keeps the Codex session on the local computer and runs commands in the selected remote checkout through its Codex executor. **Use [computer name]’s account** uses the account and native session on that computer. Existing chats can switch computers between turns, and earlier runs keep their recorded execution locations.

Delegated commands are persisted before dispatch on both ends. The device retains
run/approval state and native IDs; the coordinator polls revisions with bounded
reconnect backoff. Only status reads are retried. A cancellation or reconciliation
of a request not yet received creates a durable rejection record, preventing a
late request from launching. An interrupted admission or workspace operation is
never silently repeated. Device restart requires native-run reconciliation; hub
restart reconnects to the device’s existing run receipts.

Shared-context reads and bounded lead/worker/peer commands travel through a scoped
device outbox. They expire when the coordinator is unavailable; current native
work can continue. Device workers get isolated worktrees. Completed binary patches
are retained in the hub’s artifact store and require explicit review/integration.
Integration requires a clean destination at exactly the captured base commit;
different checkout revisions are never force-reset. Local and device-owned leads
can receive results. Uncertain remote integration requires manual inspection and
Reconcile, which releases its retained operation receipt without replaying it.

This implements Codex runtimes on existing Linux devices. Other provider adapters,
VM provisioning, live process migration, and relocating an existing native session
remain outside this change. No provider credentials or native stores are migrated.
Validation: targeted hub/frontend compilation, production build, installer syntax,
and diff checks. No tests or live SSH/agent-turn checks were run.

Remote service code is compiled to JavaScript on the hub before transfer. SQLite uses the device’s built-in Node module when available, otherwise Python 3’s sqlite3 module through a private local socket. The fallback retains a live SQLite connection so transactions, WAL durability, and exclusive ownership locks remain intact. No Node installation or project configuration is changed.

SSH passwords are saved in the hub computer’s macOS Keychain or Linux Secret Service (via secret-tool), scoped to the hub and host ID. Host records contain only a saved-password flag. Passwords are sent to the credential-store utility over stdin, reused after restarts, and deleted when forgotten or when the host is removed. Previously memory-only passwords must be entered once to save them.
