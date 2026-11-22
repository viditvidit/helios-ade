# Helios purpose and development rules

For the current feature guide and usage examples, see [Helios features](features.md).

## What we are building

Helios is a **multi-agent ADE (agentic development environment)**. Its goal is to let a user develop one project with several coding agents, using the accounts, subscriptions, and computers they already own. Planning, implementation, delegation, and review belong in one workspace, with chat, files, diffs, terminals, and previews connected to the agent doing the work.

Helios runs Codex through app-server and Cursor and Antigravity through ACP. Each harness owns its native execution and sessions. Helios owns the shared project experience and coordination.

### One project, several agents

A project represents a repository and its chats across computers. A participant belongs to a chat and has its own account, selected model, native session, and working folder. Several participants can use the same account, or different accounts of the same harness. Adding another participant must not replace an existing participant's native identity.

Users can select a participant for the next turn, hand work to another participant in the same chat, or assign separate tasks to workers. Each participant continues its own native session. Handoffs supply bounded, attributed shared context and Git change summaries; the context bridge can retrieve original messages and tool output. A shared chat does not imply one shared provider session or an unlimited copy of every agent's history.

Read the [glossary](GLOSSARY.md) before changing project, checkout, or participant behavior.

### Move between local and cloud work

The goal is to choose where work happens without leaving the project or rebuilding its conversational context. Today, a cloud computer means a **user-provided Linux VM or other Linux machine connected over SSH**. Helios installs its device service and maps a checkout on that computer to the existing project. It can reuse a matching checkout or clone the repository when adding the device.

The titlebar computer selector routes files, diffs, Git operations, terminals, and previews to the selected checkout. A named computer also selects the execution target for the next turn using that device's configured account mode. **Follow active agent** uses the participant's resolved computer for follow-up turns and shows its actual working folder, including a worker worktree. **This computer** shows the original local checkout.

Make switching seamless at the workspace level while preserving execution ownership: existing runs retain their recorded account, computer, and folder. Each checkout has its own branch, files, and uncommitted changes. Switching views does not synchronize files or migrate a native session. Use Git to share committed work, or the reviewed worker-patch workflow to integrate contributions. An unavailable computer must remain visibly unavailable rather than silently falling back to local execution. Setup and current routing are documented in the [device guide](docs/device-workspaces.md).

### Bring subscriptions on either computer

Account ownership and execution location are separate choices. The **hub computer** is the machine running the coordinating Helios hub; a **device** is a connected remote machine. The current modes are:

| Mode | Account and native session live on | Files and commands live on |
| --- | --- | --- |
| Local account, local work | Hub computer | Local project checkout |
| Device-owned account | Remote device, using its own provider account | Device's mapped checkout or worker worktree |
| **Use local account** on a device | Hub computer, using its selected Codex account | Remote checkout through a compatible Codex executor |

**Settings → Agents** manages accounts on the selected computer. See [Codex accounts](hub/README.md#accounts-and-source-chats) and [Cursor and Antigravity setup](hub/README.md#cursor-and-antigravity). **Settings → Devices** connects remote computers and chooses their account mode. It also shows each device’s GitHub CLI account and can authorize HTTPS Git on that device using the local browser. Device-owned credentials and native histories stay on the device; using that device's subscription does not require copying the hub's credentials there. **Use local account** requires the remote `codex exec-server` setup described in the [hub guide](hub/README.md). Show which account supplies access and where the work executes before dispatch.

Linked local or SSH source chats retain their original history and provenance. Importing a chat does not transfer its credentials or native session ownership; these chats remain read-only unless exclusive ownership can be established.

### Orchestration and parallel work

Independent chats can run alongside one another. Within a shared chat, the first participant is the lead. Users assign work through **Team**, and the lead can use the context bridge to assign bounded tasks to existing workers and inspect team status. Participants can also send explicitly addressed, read-only peer questions. Peer messages are for consultation; code-writing work uses assignments.

The current scheduler admits up to three active or uncertain runs per hub, protects a participant from overlapping runs, and prevents conflicting writers in the same workspace. Contributor assignments wait for an ordinary active turn in their chat to finish, then eligible workers can run in parallel in isolated worktrees. Parallelism means separate execution workspaces, not several agents editing the same checkout unchecked.

Local workers, device-owned workers, and **Use local account** remote workers support isolated contributor worktrees and reviewed integration. Preserve the account and execution ownership of each path and surface unavailable devices. Team assignments use the selected or followed computer as the integration destination. Repeat assignments and peer questions use the worker's recorded computer and worktree.

Completed worker changes are captured for **Review result**. **Integrate reviewed changes** applies the approved patch to the index of a clean destination at the recorded base revision. Diverged destinations require manual integration, with the worker checkout retained. Keep assignments, approvals, results, and durable run receipts attached to the chat so reconnecting resumes observation of the original work rather than launching it again.

## Engineering rules — apply before writing code

- **Use the `ponytail` skill for code work.** Make the smallest understandable change that solves the problem. Planning and answering questions use their own workflows.
- **Use the framework before rebuilding it.** Check the existing React, Tauri, Codex app-server, and hub facilities before adding a component, transport, or runtime abstraction. Add the missing behavior at the existing boundary.
- **Fix the cause at the shared boundary.** Trace the renderer, hub, and native or remote caller before fixing a symptom. Keep protocol-specific behavior with its owner. Respect the selected account and model, and surface unsupported capabilities or unavailable devices.
- **Keep modules small and focused.** Name each module for its responsibility. Split mixed responsibilities when that makes the flow easier to follow. Reuse existing helpers and remove duplication proven unnecessary within scope.
- **Require evidence for added complexity.** Automatic retries, fallbacks, new recovery paths, and speculative extension points need a concrete failure or use case. Keep existing validation and durability protections intact.
- Use configuration for machine-specific paths and endpoints. Keep account credentials with the native account or operating system credential store.

## Runtime and data principles

Each harness owns its native sessions and provider execution. The hub owns managed chat state, run admission, durable receipts, and remote coordination. The renderer owns drafts and layout preferences. Tauri owns local native workspace operations.

- **Identity.** Reuse the bound native session on continuation. Keep the selected account, model, computer, and project folder explicit. An unavailable device surfaces an error. A handoff between accounts keeps each native session on its owning computer.
- **Permissions.** Offer Helios **Read-only Plan** only when the backend can enforce it. ACP modes use provider permissions and take the workspace write lock. Show modes and actions that the selected provider supports.
- **Codex routing.** Set the turn's execution environment and workspace root from the resolved checkout, including when resuming a native session.
- **Recovery.** Persist intent before dispatch and preserve run IDs on reconnect. Keep approvals, cancellation, and workspace operation receipts tied to the original run. Queued follow-ups wait for temporary admission contention and remain held when their previous turn has an uncertain outcome. Inspect uncertain outcomes before reconciliation. Never replay an uncertain turn or Git operation automatically.
- **Data ownership.** Keep provider credentials and source histories in their original stores. The hub persists managed chat state and keeps large results in its artifact store. Read saved transcripts through the orchestration store, including when preparing side-chat context. Shared context carries bounded, attributed excerpts and keeps the current request distinct from quoted history.
- **Integration.** Keep worker edits in their worktree until review. Integrate the approved patch only into a clean destination at the recorded base. Preserve the worker checkout when changes need manual integration.

Read the [hub README](hub/README.md) before changing execution, account routing, storage, recovery, or SSH packaging.

## UI rules

- Reuse Helios's components, theme tokens, and patterns, including established uses of gradients, shadows, and borders. Check that new UI works in light and dark themes and that focused, active, and disabled controls are distinguishable.
- Keep common actions within reach and use concise labels. Match the surrounding screen's spacing and controls when changing a feature.
- Show plans, work details, and results next to the conversation or workspace action they belong to. Keep approvals and pending questions visible until resolved. Preserve drafts, run identity, and workspace selection during navigation and reconnects.
- Use Settings to manage connections and accounts. Use the title bar and chat controls for computer, workspace, and participant selection.
- Scope slash suggestions to the selected agent and its execution route. Use chat controls for Helios workspace actions and `$` for Codex skills.

## Repository map and READMEs

| Location | Responsibility |
| --- | --- |
| [`src/app`](src/README.md) | Desktop navigation, project and computer selection, and pane composition. |
| [`src/features`](src/README.md#renderer) | Conversations, sessions, hub connection, settings, terminal, and workbench. |
| [`src-tauri`](src-tauri/README.md) | Native window, local project and Git commands, terminal processes, and preview webviews. |
| [`hub`](hub/README.md) | Persistence, Codex accounts and runs, imports, team coordination, and connected computers. |
| [`docs/device-workspaces.md`](docs/device-workspaces.md) | Setup and routing for a project with checkouts on several computers. |

Use each feature's existing entrypoint where it exposes the needed symbol. Keep generic UI in shared components and keep product behavior with the feature that owns it. Preserve wire contracts when moving code, including paths used by compiled device packages and subprocesses.

Use PascalCase for renderer feature directories and first-party component files, camelCase for renderer hooks and helpers and hub TypeScript and JavaScript modules, kebab-case for `components/ui` primitives, and snake_case for hub Python helpers. Keep entrypoints such as `main.tsx`, `index.ts`, and `server.ts`.

Give each meaningful package and feature a concise README. When adding or materially changing a module, update the owning README with its purpose, responsibility, main flow, and any setup people need. Keep the README about current behavior and link to related owners.

When a change affects behavior, workflow, setup, or project rules, update AGENTS.md and the relevant feature guides and READMEs in the same change. Check each document against the implemented behavior and keep it current.

## Working with the user

- Respect the requested mode and scope. Clarify choices that would materially change the outcome. Follow explicit current instructions when they override repository defaults.
- Break large plans into granular, independently reviewable phases. Keep unrelated work separate and report what was actually verified.
- Inspect the branch and working tree before editing. Preserve unrelated work and respect exclusions. Commit, push, deploy, or open a PR only when requested. Prefer granular commits and use the GitHub connector for GitHub operations.
- Create or run tests and use browser or computer automation only when requested. Run `npm run lint` only when explicitly requested. Use targeted compilation, syntax and diff checks for ordinary changes. Report live verification only when it was performed.
