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

Phase 2 covers local execution. Remote hosts, participant
handoffs, and isolated worker worktrees remain later phases. Account login changes
are blocked while that account has active or uncertain runs.

Validation commands (compilation only):

```sh
npm run check:hub
npm run build
```

## Local Codex imports (Phase 3)

Settings → Agent → Import Codex chats discovers JSONL transcripts in the selected
connection's `sessions` and `archived_sessions` folders. Select up to 20 chats and
map each to an existing or new absolute project directory on the hub computer.
Discovery is limited to 2,000 files; each transcript is limited to 32 MB. Skipped
sources and malformed records are reported, never represented as complete history.

Imports retain native IDs, host/home provenance, and a content-addressed copy of the
original transcript. The chat notice can download that archive. Text messages are
normalized for viewing; tool records and embedded attachment data remain in the
archive. External attachment files are not copied; their references may become
unavailable. Reimport uses deterministic identities and updates the existing chat.
Project mapping and provenance commit atomically with a durable event; conflicting
workspace revisions abort the import. Source files and credentials are untouched.

This adapter reports **history only**: the native Codex store does not provide a
verified exclusive ownership lease through the filesystem importer. Helios blocks
execution for imported IDs, rather than silently creating or resuming a native
conversation. Native continuation remains unavailable until ownership can be
established. Discovery/import starts no Codex runtime. Antigravity, Cursor, OpenCode,
and remote-store import remain outside this phase.
