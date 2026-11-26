# Run the hub, back up data, and recover work

[Documentation home](../README.md) · [Internals guide](../internals/README.md)

The hub is the local service behind managed agent turns, shared chat state, and device coordination. During Tauri development, the desktop starts and connects to it for you. Run it separately when you want to control its data directory or start it independently of the development desktop.

## Start a standalone hub

From the repository root, use Node.js 24 or newer and install the provider CLIs you plan to use. Codex uses the version pinned by the hub. Cursor and Antigravity are configured under **Settings → Agents**. Set the token and start the hub in the same shell. [Provider setup and versions](../../hub/README.md#run-the-hub)

```sh
export HELIOS_HUB_TOKEN="$(openssl rand -hex 32)"
npm run hub -- --data-dir "$HOME/.helios/hub"
```

The default endpoint is `127.0.0.1:1421`. Enter the same token in **Settings → Connections**. Stop an existing dev hub on that port before starting another one there. To keep an experiment separate from your regular history, pass a different absolute data directory.

## Back up the hub

Stop the desktop's dev hub or the standalone hub before backing it up. Copy the whole data directory, including SQLite sidecar files if present. Copy device data on each device that owns runs you need to preserve.

| Location | What it contains |
| --- | --- |
| `~/.helios/hub/state-v2.sqlite` | Active shared projects, chats, orchestration records, and routing state on the coordinating hub. |
| `~/.helios/hub/state-before-legacy-workspace-upgrade.sqlite`, if present | The consistent SQLite snapshot taken before Team and executor retirement. |
| `~/.helios/hub/state.sqlite`, if present | The legacy file retained when v2 was created. Its contents stop following v2 after cutover. |
| `~/.helios/hub/artifacts/` | Stored payloads and other content addressed by hash. Keep these with the database that references them. |
| `~/.helios/hub/accounts/` | Managed account profiles. Detected native accounts and some secrets have their own locations. |
| `~/.helios/devices/<coordinator-hub-id>/data/` on Linux | The device-owned service's state and account profiles. |

Drafts and layout preferences live in the desktop's storage. Provider credentials and external chat histories may live in the provider's native store or the operating system's credential store. A hub backup alone does not move those credentials or duplicate the project checkouts.

For a migration problem, preserve the database files and the artifacts directory before troubleshooting. Use separate data directories when you compare a legacy build with v2. [SQLite cutover](../internals/orchestration-and-storage.md#database-cutover)

## Recover a run

**Uncertain** means Helios cannot verify what happened after dispatch. The agent may still be running or may have already made changes. Opening a new turn in the same workspace before resolving it could repeat work.

On restart, the owning hub checks whether uncertain local runs are inactive and reconciles those it can verify. If a Cursor run had been waiting for plan approval, its saved plan remains available to open after that approval expires.

1. Read the status in the original chat. Check the recorded computer and checkout.
2. If the run was device-owned, reconnect that device in **Settings → Devices**. The hub checks the original run receipt and can recover its outcome when the device has it.
3. If the run is still uncertain, inspect the run’s working checkout, any other registered folders it could write, and, where possible, the native process on the recorded computer. Check for running commands, edits, and staged changes before choosing **Reconcile**.
4. Reconcile when the original work is inactive. If the provider still reports it active, resolve it there first. Review any resulting changes before sending a fresh turn.
5. Resume or discard held follow-ups explicitly. A follow-up retains its original account, participant, computer, and checkout.

A workspace operation can block several chats that use the same checkout. Queued and delegated turns wait while Git is running. If the hub receives Git’s error, it records the failure and releases the checkout. If the outcome is unknown, inspect the branch and working tree on the named computer, confirm the operation has stopped, then use **I inspected the outcome** in **Settings → Devices**.

```mermaid
flowchart TD
    A["Connection lost after dispatch"]
    A --> B["Reconnect the recorded device"]
    B --> C{"Original outcome available?"}
    C -- "Yes" --> D["Show the original outcome"]
    C -- "No" --> E["Inspect the agent and checkout"]
    E --> F["Reconcile once the original work is inactive"]
    D --> G["Review changes and queued follow-ups"]
    F --> G
```

For example, if SSH drops while a Linux Codex turn edits a file, reopen the same Linux checkout after reconnecting and inspect **Changes**. If the device still has the completed receipt, the original turn can settle from that receipt. If it remains uncertain, verify the original work has stopped and reconcile. The hub never sends the old prompt again to recover it. [Device reconnection](../device-workspaces.md) · [Provider inactivity checks](../../hub/providerRuns.ts)

## Upgrade a legacy workspace

The hub creates `state-before-legacy-workspace-upgrade.sqlite` in its data directory before retiring Team and local-account SSH execution. It preserves assignment records, run receipts, SSH connections, native bindings, patch artifacts, and worktrees. Earlier Team records remain available for manual recovery from the database and artifacts directory.

If the upgrade reports active or uncertain records, start the previous release with the same data directory and use it to finish or reconcile those records. Close any listed SSH terminals. Quit the previous release before retrying the upgrade. Review or export any captured patches you need to apply. Use a device-owned account to replace a queued follow-up held on an old executor route.
