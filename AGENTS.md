# Helios purpose and development rules

## What we are building

Helios is a desktop workspace for coding agents. A user can open a project, plan
and build in the same chat, and inspect the agent's changes, terminal, and preview
alongside the conversation. The workspace should make it obvious which account,
computer, and project folder a turn will use.

- **Projects and computers.** A project can have a separate checkout on each
  computer. Keep each checkout's branch, files, and uncommitted changes attached
  to that computer. Use the [glossary](GLOSSARY.md) for project and participant
  terminology and the [device guide](docs/device-workspaces.md) for cross-computer
  workflows.
- **Chats and participants.** A shared chat can contain several participants,
  each with its own account, native session, and working folder. Preserve the
  participant and execution location recorded for earlier turns.
- **Work and review.** Keep plans, activity, approvals, and results with the
  chat. Workers can use isolated worktrees. Users review the resulting patch
  before integrating it into the project checkout.
- **Source chats.** Linked Codex chats show history from their original store.
  Treat that history as read-only unless exclusive native ownership can be
  established.

## Engineering rules — apply before writing code

- **Use the `ponytail` skill for code work.** Make the smallest understandable
  change that solves the problem. Planning and answering questions use their
  own workflows.
- **Use the framework before rebuilding it.** Check the existing React, Tauri,
  Codex app-server, and hub facilities before adding a component, transport, or
  runtime abstraction. Add the missing behavior at the existing boundary.
- **Fix the cause at the shared boundary.** Trace the renderer, hub, and
  native or remote caller before fixing a symptom. Keep protocol-specific
  behavior with its owner. Respect the selected account and model, and surface
  unsupported capabilities or unavailable devices.
- **Keep modules small and focused.** Name each module for its responsibility.
  Split mixed responsibilities when that makes the flow easier to follow. Reuse
  existing helpers and remove duplication proven unnecessary within scope.
- **Require evidence for added complexity.** Automatic retries, fallbacks, new
  recovery paths, and speculative extension points need a concrete failure or
  use case. Keep existing validation and durability protections intact.
- Use configuration for machine-specific paths and endpoints. Keep account
  credentials with the native account or operating system credential store.

## Runtime and data principles

Codex owns its native sessions and provider execution. The hub owns managed chat
state, run admission, durable receipts, and remote coordination. The renderer
owns drafts and layout preferences. Tauri owns local native workspace operations.

- **Identity.** Reuse the bound native session on continuation. Keep the selected
  account, model, computer, and project folder explicit. An unavailable device
  surfaces an error. A handoff between accounts keeps each native session on its
  owning computer.
- **Recovery.** Persist intent before dispatch and preserve run IDs on reconnect.
  Keep approvals, cancellation, and workspace operation receipts tied to the
  original run. Inspect uncertain outcomes before reconciliation. Never replay an
  uncertain turn or Git operation automatically.
- **Data ownership.** Keep provider credentials and source histories in their
  original stores. The hub persists managed chat state and keeps large results in
  its artifact store. Shared context carries bounded, attributed excerpts and
  keeps the current request distinct from quoted history.
- **Integration.** Keep worker edits in their worktree until review. Integrate the
  approved patch only into a clean destination at the recorded base. Preserve
  the worker checkout when changes need manual integration.

Read the [hub README](hub/README.md) before changing execution, account routing,
storage, recovery, or SSH packaging.

## UI rules

- Reuse Helios's components, theme tokens, and patterns, including established
  uses of gradients, shadows, and borders. Check that new UI works in light and
  dark themes and that focused, active, and disabled controls are distinguishable.
- Keep common actions within reach and use concise labels. Match the surrounding
  screen's spacing and controls when changing a feature.
- Show plans, work details, and results next to the conversation or workspace
  action they belong to. Keep approvals and pending questions visible until
  resolved. Preserve drafts, run identity, and workspace selection during
  navigation and reconnects.
- Use Settings to manage connections and accounts. Use the title bar and chat
  controls for computer, workspace, and participant selection.

## Repository map and READMEs

| Location | Responsibility |
| --- | --- |
| [`src/app`](src/README.md) | Desktop navigation, project and computer selection, and pane composition. |
| [`src/features`](src/README.md#renderer) | Conversations, sessions, hub connection, settings, terminal, and workbench. |
| [`src-tauri`](src-tauri/README.md) | Native window, local project and Git commands, terminal processes, and preview webviews. |
| [`hub`](hub/README.md) | Persistence, Codex accounts and runs, imports, team coordination, and connected computers. |
| [`docs/device-workspaces.md`](docs/device-workspaces.md) | Setup and routing for a project with checkouts on several computers. |

Use each feature's existing entrypoint where it exposes the needed symbol. Keep
generic UI in shared components and keep product behavior with the feature that
owns it. Preserve wire contracts when moving code, including paths used by
compiled device packages and subprocesses.

Use PascalCase for renderer feature directories and first-party component files,
camelCase for renderer hooks and helpers and hub TypeScript and JavaScript
modules, kebab-case for `components/ui` primitives, and snake_case for hub Python
helpers. Keep entrypoints such as `main.tsx`, `index.ts`, and `server.ts`.

Give each meaningful package and feature a concise README. When adding or
materially changing a module, update the owning README with its purpose,
responsibility, main flow, and any setup people need. Keep the README about
current behavior and link to related owners.

## Working with the user

- Respect the requested mode and scope. Clarify choices that would materially
  change the outcome. Follow explicit current instructions when they override
  repository defaults.
- Break large plans into granular, independently reviewable phases. Keep
  unrelated work separate and report what was actually verified.
- Inspect the branch and working tree before editing. Preserve unrelated work
  and respect exclusions. Commit, push, deploy, or open a PR only when requested.
  Prefer granular commits and use the GitHub connector for GitHub operations.
- Create or run tests and use browser or computer automation only when requested.
  Run `npm run lint` only when explicitly requested. Use targeted compilation,
  syntax and diff checks for ordinary changes. Report live verification only
  when it was performed.
