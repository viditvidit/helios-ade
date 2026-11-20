# Codex runtime

The hub requires Node.js 24 and **Codex CLI 0.171.0**. Other CLI versions are
rejected before launching an app-server. `HELIOS_CODEX_BIN` optionally selects an
absolute executable path. The protocol was inspected using this version's
`app-server generate-json-schema --experimental` output; no live agent turn has
been exercised as part of this implementation.

Connect to the hub, expand **Codex accounts**, and add a named account. Each account
gets a separate `accounts/<id>` directory under the hub data directory, used as its
`CODEX_HOME`. **Sign in** displays a device authorization URL and code. Complete
that flow in your browser, then **Refresh accounts** to load the model catalog.
Select an account/model in the composer before sending. Existing native threads
stay pinned to their account; selecting another account produces an explicit error.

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

Phase 2 covers local execution. Remote hosts, native history import, participant
handoffs, and isolated worker worktrees remain later phases. Account login changes
are blocked while that account has active or uncertain runs.

Validation commands (compilation only):

```sh
npm run check:hub
npm run build
```
