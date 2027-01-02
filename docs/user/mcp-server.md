# Connect outside assistants with Helios MCP

[User guide](README.md)

Helios provides a local stdio MCP server so outside MCP clients can inspect projects, read chats, start or queue messages, review turn diffs, and stop active runs through your running Helios hub.

## Security and approval boundaries

- **Local loopback only.** The MCP server reads `connection.json` from the hub data directory and talks only to `127.0.0.1`. It never exposes bearer tokens, agent credentials, account homes, or project environment variables to the client.
- **Approvals stay in Helios.** There is no tool to answer approval cards, questions, or reconciliation prompts. New chats created over MCP default to `ask` (only `ask` or `workspace-auto` are permitted for build mode; `auto` and `full` are rejected). Both direct turns and queued follow-ups send explicit safe settings so MCP never inherits `auto` or `full` permissions from an earlier run, and `send_message` refuses when a chat has pending approvals or needs attention.
- **Explicit routing and strict validation.** `send_message` preserves a chat’s recorded checkout (treating an unset `hostId` as `local`), compatible participant binding, and compatible explicit native agent mode. Unavailable recorded models or computers and unsupported mode or permission settings are refused instead of switching silently.
- **Scoped access.** Restrict the server to specific projects with `--project` (or `HELIOS_MCP_PROJECTS`), and disable mutations with `--read-only` (or `HELIOS_MCP_READ_ONLY=1`). Sensitive files (such as `.env*`, `.ssh/*`, `*.pem`, `*.key`) are never returned as patch text in `get_changes`.

## Tools

| Tool | Access | Purpose |
| --- | --- | --- |
| `list_projects` | Read | List visible projects in scope with registered folders and chat counts, leaving out side and delegated chats. |
| `list_chats` | Read | List scoped chats with state (`idle`, `working`, `needs input`, `needs attention`). |
| `read_chat` | Read | Read paginated turns from a scoped chat (tool outputs and reasoning omitted by default). |
| `get_status` | Read | Inspect one chat's run, pending Helios approvals, queue, and delegations, or a scoped hub summary when `chatId` is omitted. |
| `get_changes` | Read | List files changed by turns in a chat, with optional bounded unified diffs (`includePatches: true`). |
| `create_chat` | Write | Create a new chat in an allowed project (`ask` or `workspace-auto` for build mode; plan mode disallows `permission`). |
| `send_message` | Write | Start a turn on an idle chat or queue a follow-up on a working chat using explicit safe settings. |
| `stop_run` | Write | Stop the active run (and its delegated children unless `runId` is given) in a scoped chat. |

With `--read-only`, only the five read tools are advertised and accepted.

## Prerequisites

1. Helios is running (or its background hub is running: `helios hub status`).
2. For running directly from a source checkout, use Node.js 24 or newer.

## Configure an MCP client

### Packaged macOS app (`helios mcp`)

If `helios` is linked in `~/.local/bin` (installed automatically by the packaged app, or via `helios cli install`), point your stdio MCP client at `helios mcp`:

```json
{
  "mcpServers": {
    "helios": {
      "command": "helios",
      "args": ["mcp", "--project", "/path/to/your/repo"]
    }
  }
}
```

### Source checkout (`node hub/mcp.ts`)

Point your stdio MCP client at the standalone entrypoint `hub/mcp.ts` with Node.js 24+:

```json
{
  "mcpServers": {
    "helios": {
      "command": "node",
      "args": [
        "/absolute/path/to/helios/hub/mcp.ts",
        "--data-dir",
        "/Users/you/.helios/hub-dev",
        "--project",
        "/path/to/your/repo"
      ]
    }
  }
}
```

Use `~/.helios/hub` for the packaged app's hub, or `~/.helios/hub-dev` when running `npm run tauri dev`.

### Read-only configuration

Pass `--read-only` (or set `HELIOS_MCP_READ_ONLY=1`) when you only want an outside client to inspect projects, chats, status, and changes:

```json
{
  "mcpServers": {
    "helios": {
      "command": "helios",
      "args": ["mcp", "--read-only", "--project", "/path/to/your/repo"]
    }
  }
}
```

## Options and environment variables

| Flag | Environment variable | Purpose |
| --- | --- | --- |
| `--project <id\|name\|dir>` | `HELIOS_MCP_PROJECTS` (comma-separated) | Limit all tools to matching projects. Repeat `--project` for multiple projects. |
| `--read-only` | `HELIOS_MCP_READ_ONLY=1` | Expose only `list_projects`, `list_chats`, `read_chat`, `get_status`, and `get_changes`. |
| `--data-dir <path>` | `HELIOS_HUB_DATA_DIR` | Hub data directory containing `connection.json` (defaults to `~/.helios/hub`). |

When using a standalone `npm run hub` process that does not write `connection.json`, the server reads the Tauri dev token from the data directory if there is one. Otherwise it falls back to `HELIOS_HUB_TOKEN` and `HELIOS_HUB_PORT` (default `1421`) on `127.0.0.1`.

## Troubleshooting

- **"The Helios hub is not running."** Start Helios or run `helios hub start`. If you are using Tauri dev, pass `--data-dir ~/.helios/hub-dev`.
- **"This chat has a pending approval or question in Helios."** Open Helios (`helios open`) and respond to the approval card or question before calling `send_message` again.
- **"This chat's recorded model / Computer ... is unavailable."** Reconnect the device in **Settings → Devices** or sign in again in **Settings → Agents**, or pass an explicit `modelId` on an available computer.
- **"Project/Chat was not found within the allowed scope."** Check your `--project` or `HELIOS_MCP_PROJECTS` setting, or call `list_projects` to see what is in scope.
