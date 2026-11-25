# Helios purpose and development rules

For the current feature guide and usage examples, see [Helios features](features.md).

## What we are building

Helios is a **multi-agent ADE (agentic development environment)**. Its goal is to let a user develop one project with several coding agents, using the accounts, subscriptions, and computers they already own. Planning, implementation, delegation, and review belong in one workspace, with chat, files, diffs, terminals, and previews connected to the agent doing the work.

Helios runs Codex through app-server and Cursor and Antigravity through ACP. Each harness owns its native execution and sessions. Helios owns the shared project experience and coordination.

### One project, several agents

A project groups chats and folders across computers, including folders from different repositories. A stable project ID owns its chats and settings. Choose the execution checkout from the chat route or model and registered folders, independently of folder selection order. Preserve native session bindings when the user switches agents.

A folder can open a standalone project while also belonging to another project. Reopen a project when the same set of registered folders is selected. Use the project ID for chats and settings, and the computer and checkout for write admission.

Users select an account and model in the composer. Within a chat, reuse the most recent compatible Codex binding for the selected account and computer across folder, model, and effort changes. A continuation supplies workspace changes and unseen shared messages. Keep queued turns and isolated workers on their recorded routes. Handoffs supply bounded, attributed shared context and Git change summaries; the context bridge can retrieve original messages and tool output. A shared chat does not imply one shared provider session or an unlimited copy of every agent's history.

Read the [glossary](GLOSSARY.md) before changing project, checkout, or participant behavior.

### Move between local and cloud work

The goal is to choose where work happens without leaving the project or rebuilding its conversational context. Today, a cloud computer means a **user-provided Linux VM or other Linux machine connected over SSH**. Helios installs its device service. A connected device can supply folders for any project. Users can set up a device checkout from a registered local folder.

The composer dock selector has one choice per computer. Show each folder’s branch and diff counts beneath its computer as read-only details. Use the chat’s last valid checkout there or the project’s default. Files shows all registered folders and the active worktree, with each file tab tied to its computer and root. Changes groups files by checkout across the selected computer. Open diffs and stage files in their originating checkout. Choose the repository for branch, commit, and remote actions inside the Git menu. Previews use the execution checkout. The terminal dock uses that checkout for its first shell and offers the project's folders when adding tabs. A named computer also selects the execution target for the next turn using an account on that device. **Follow active agent** uses the participant's resolved computer for follow-up turns and shows its actual working folder, including a worker worktree. **This computer** is selectable when the project has a registered local folder.

Make switching seamless at the workspace level while preserving execution ownership: existing runs retain their recorded account, computer, and folder. Each checkout has its own branch, files, and uncommitted changes. Switching views does not synchronize files or migrate a native session. Use Git to share committed work and integrate delegated changes. An unavailable computer must remain visibly unavailable rather than silently falling back to local execution. Setup and current routing are documented in the [device guide](docs/device-workspaces.md).

### Bring subscriptions on either computer

Choose an account on the computer that will run the turn. The **hub computer** is the machine running the coordinating Helios hub; a **device** is a connected remote machine. The current modes are:

| Mode | Account and native session live on | Files and commands live on |
| --- | --- | --- |
| Local account, local work | Hub computer | Local project checkout |
| Device-owned account | Remote device, using its own provider account | Device's mapped checkout or worker worktree |

**Settings → Agents** manages accounts on the selected computer. See [Codex accounts](hub/README.md#accounts-and-source-chats) and [Cursor and Antigravity setup](hub/README.md#cursor-and-antigravity). **Settings → Devices** connects remote computers. It also shows each device’s GitHub CLI account and can authorize HTTPS Git on that device using the local browser. Provider sign-in opens on the desktop for local and SSH accounts. The owning runtime completes authorization and stores the credentials. A local Codex connection can reuse an existing home accessible to the hub user. Change a connection’s home before it owns native chats. Device-owned credentials and native histories stay on the device; using that device's subscription does not require copying the hub's credentials there. Show which account supplies access and where the work executes before dispatch.

Linked local or SSH source chats retain their original history and provenance. Importing a chat does not transfer its credentials or native session ownership; these chats remain read-only unless exclusive ownership can be established.
Hide linked, source-only chats from workspace navigation by default. **Settings → General → Show agent-native threads** controls their visibility locally. Chats with Helios-run turns stay visible.

### Orchestration and parallel work

Send the full request to the selected agent, including any computer mentions. When the user asks another agent to help, the selected agent delegates the requested part through the context bridge. Each delegation creates a linked chat with its own account, native session, run receipt, and checkout. Use the selected checkout or an explicit Git worktree. Transfer code with Git before delegating work that depends on changes from another computer.

Normal Codex turns use native tools across the project folders on their execution computer. Record those roots on the run and use them for sandbox access and write admission. Isolated workers keep their assigned root. Reserve the Codex project bridge for other computers. ACP agents prefer native reads and can use the bridge for a registered folder they cannot access. Direct project commands outside the active checkout use a sandbox on the owning computer and durable checkout locks. Run Git mutations in a native turn on the target checkout. Connected desktop Git actions share the checkout locks on the local computer. Keep Full access scoped to the native run. Use the linked-chat flow when the user asks another agent to act, including for read-only review.

The hub admits up to three active or uncertain runs and prevents conflicting writers in the same workspace. A side chat and its direct parent may run together on their shared checkout with their selected permissions. Side-chat context directs the agent to make workspace changes only when explicitly asked in that chat. Reconnect observes existing work. Return a settled child’s result to the originating turn while it can wait. Otherwise queue an internal continuation on the saved parent route and show its answer under the original request. Hold continuation if the route or originating run needs attention.


## Engineering rules — apply before writing code

- **Use the `ponytail` skill for code work.** Make the smallest understandable change that solves the problem. Planning and answering questions use their own workflows.
- **Use the framework before rebuilding it.** Check the existing React, Tauri, Codex app-server, and hub facilities before adding a component, transport, or runtime abstraction. Add the missing behavior at the existing boundary.
- **Fix the cause at the shared boundary.** Trace the renderer, hub, and native or remote caller before fixing a symptom. Keep protocol-specific behavior with its owner. Respect the selected account and model, and surface unsupported capabilities or unavailable devices.
- **Keep modules small and focused.** Name each module for its responsibility. Split mixed responsibilities when that makes the flow easier to follow. Reuse existing helpers and remove duplication proven unnecessary within scope.
- **Require evidence for added complexity.** Automatic retries, fallbacks, new recovery paths, and speculative extension points need a concrete failure or use case. Keep existing validation and durability protections intact.
- Use configuration for machine-specific paths and endpoints. Keep account credentials with the native account or operating system credential store.

## Runtime and data principles

The packaged macOS app and Tauri dev use separate loopback ports and hub data directories so they can run together.

Each harness owns its native sessions and provider execution. The hub owns managed chat state, run admission, durable receipts, and remote coordination. The renderer owns drafts and layout preferences. Tauri owns local native workspace operations.

- **Identity.** Reuse the bound native session on continuation. Keep the selected account, model, computer, and project folder explicit. An unavailable device surfaces an error. A handoff between accounts keeps each native session on its owning computer.
- **Permissions.** Offer Helios **Read-only Plan** only when the backend can enforce it. Codex Build defaults to **Ask** and applies the explicit **Auto-review** (when supported), **Auto (sandboxed)**, or **Full access** choice to each eligible turn. ACP modes use provider permissions and take the workspace write lock. Show modes and actions that the selected provider supports.
- **Codex routing.** Set the execution environment or working directory from the resolved checkout on every turn. Check optional features against the installed app-server protocol and require enforceable workspace permissions. Keep CLI updates opt-in. Centralize device runtime and managed agent updates in **Settings → Updates**. Compare a running device with the bundled release during discovery. Show blockers before restarting it. A confirmed stop-and-update action may interrupt that device’s Helios runs and terminal jobs. Recheck device health before shutdown and preserve uncertain operations for reconciliation. Keep the desktop and hub on their local build workflow.
- **Recovery.** Persist intent before dispatch and preserve run IDs on reconnect. Keep approvals, cancellation, and workspace operation receipts tied to the original run. Queued follow-ups wait for temporary admission contention and remain held when their previous turn has an uncertain outcome. Inspect uncertain outcomes before reconciliation. Never replay an uncertain turn or Git operation automatically.
- **Data ownership.** Keep provider credentials and source histories in their original stores. The hub persists managed chat state and keeps large results in its artifact store. Read saved transcripts through the orchestration store, including when preparing side-chat context. Shared context carries bounded, attributed excerpts and keeps the current request distinct from quoted history.
- **Integration.** Preserve explicit worktrees for inspection and Git integration.

Read the [hub README](hub/README.md) before changing execution, account routing, storage, recovery, or SSH packaging.

Keep runtime recovery available for paired devices whose service is down. Bundle hub runtime dependencies with the SSH and macOS releases.

## UI rules

- Show the files changed by a completed turn in a separate card beneath its reply. Show aggregate additions and deletions in the collapsed header and omit dividers between the header and file rows. Label partial counts when some file totals are unavailable. Place each delegation between its originating turn’s model details and response. Fade the single-line message when it overflows. Vertically center status, elapsed time, and available line totals. Highlight the entire card on hover and align Stop to the right of the agent and computer row. Open the child in the right-hand workbench on its recorded checkout for details. Use recorded turn changes or provider edit records. Keep checkout-wide Git status in Changes.

- Reuse Helios's components, theme tokens, and patterns, including established uses of gradients, shadows, and borders. Check that new UI works in light and dark themes and that focused, active, and disabled controls are distinguishable.
- Keep terminal tabs together in the chat dock and pin each shell to its computer and checkout. Label tabs with the computer and shell’s directory, using its starting folder until the shell reports its working directory. Use a keyboard focus underline on tabs. Persist each chat’s tabs, selection, and dock visibility locally. Quitting the desktop detaches its shells. Reopening the chat reattaches to its original terminals. Closing a terminal tab ends its shell and terminal jobs. Give the focused macOS terminal Command+K for clearing, Option word editing, and Command line editing.
- Group Copy, Edit, and Retry beneath sent messages. Edit opens the prompt in its bubble. Retry resends the original prompt and attachments. Both regenerate from that point in the same managed chat. Start a fresh native session with the earlier transcript and preserve filesystem changes and run receipts.
- Keep the composer prompt and dock free of focus rings. Connect the inset computer and branch shelf to the top of every composer. Each side chat chooses its computer independently of the parent. Show the recorded route as read-only in delegated chats. Allow one mode, permission, or model selector at a time. Show message copy controls and local 12-hour timestamps on hover and keyboard focus. Show response actions after the response completes. Confirm a successful copy with a plain green check on both user and agent messages. Place response actions below the files changed summary. Show recorded elapsed work time when it is available. Keep common actions within reach and use concise labels. Match the surrounding screen's spacing and controls when changing a feature.
- Show feedback inline near the relevant control. Use toasts only when explicitly requested.
- Keep Markdown list markers before the composer caret. Open an editable, full-width code block on the third backtick. Keep Markdown fences in the draft source, use Enter for a newline inside the block, and let Up and Down leave it at the first or last line. Use theme syntax colors and offer a copy control on message code blocks with a green check on success.
- Give icon controls accessible names. Use visible labels or inline descriptions for information people need.
- Group model choices by verified subscription identity across computers. Show a badge for each distinct account when a provider has multiple accounts, and include the chosen account in the composer model label. When the selected model is unavailable on the chosen computer, show empty composer selectors.
- Show the recorded agent, model, and reasoning effort on each reply in main and side chats. Show plans, work details, and results next to the conversation or workspace action they belong to. Keep scoped permission grants bound to the originating turn. Show the requested access before approval and retain the decision in Work details. Show one approval or question request per chat. Advance when the user submits a response and restore a request if its response fails and it is still pending. Use a question mark while a turn needs input and the activity animation while work or response delivery is in progress. Preserve drafts, run identity, and workspace selection during navigation and reconnects.
- During a run, use the **Follow-ups during a run** preference for Enter and the send control. Default to Queue and use Command+Enter on macOS or Ctrl+Enter elsewhere for the opposite action. Use the current turn’s steering capability. Keep each steer bubble at its recorded position in that turn, with later output beneath it. Show sending or uncertain delivery beneath the bubble. The primary action falls back to Queue when steering is unavailable. An explicit steering shortcut leaves the draft in place and explains unavailability. Show queued messages as single-line previews in the computer and branch dock with edit and delete actions. Edit withdraws the message and focuses the composer with its text as a draft. Protect existing drafts and attachments. Offer Resume for held hub follow-ups on their saved route.
- When a response is paused and the composer is empty, show a play icon in the primary composer button. Continue beneath the original prompt and keep the partial reply visible. Show the send arrow when the user enters a follow-up.
- Show pending agent questions in a floating card above the composer. Display one numbered question at a time for multi-question requests. Use header chevrons and Left and Right arrow keys to move between questions while preserving answers and normal cursor movement in text fields. Offer Continue after answering a question when more answers are needed.
- Show a delegated chat’s approval or question in its composer while its tab is visible. For a background tab or closed workbench, show the request above the visible parent composer, or the main composer if the parent is a hidden side chat. Give the composer’s own requests priority, then show the oldest eligible delegated request. Show the originating computer and thread inside permission cards and forwarded question cards. Keep partial answers and submission errors by request in renderer memory. Show **Agent is asking a question** with a question-mark icon on the delegation card while it needs input.
- Show Cursor and Antigravity permission requests in the floating approval card. Display the command or action and any reported paths, keep the provider’s detailed payload available, and use its offered decisions. Cap command previews and scroll long commands inside the preview.
- Use Settings to manage connections, accounts, and project registrations. Share the project dialog with the sidebar and Open Project shortcut. Let users choose local folders with the native picker and browse or enter paths on connected SSH devices. Load Devices, Connections, and Imports once per Settings visit. Use the composer dock for computer and branch selection and the composer for model selection.
- In the project folder dialog, show the selected folder list only when the selection spans multiple computers. Close after a successful add or edit and show save errors in the dialog.
- Settings → Usage reports provider subscription limits by agent and account. Cache the initial results for the hub connection and refresh the affected account after a completed response. Read limits on the owning runtime and group duplicate connections by verified subscription identity. List computers on hover or focus of the account’s device count, omit signed-out and unavailable connections from the comparison, and show reset windows in local time.
- Keep workbench width, visibility, and folder expansion per chat. Let the right sidebar resize to 75% of the workspace and snap to 50% when released near the midpoint. A double-click on its divider resets the width. Center the browser URL field and shortcut cards for Changes, Files, and Terminal in New tab. Use the Settings surface color for the field and cards. Keep the New tab label compact and use ringless focus states for the URL field and tabs. Show Back, Forward, Refresh, and a top border on the open page. Use the website title and favicon in its tab when available. Offer Side chat when it can start. List existing side chats as rows on New tab and in the title-bar menu. Use an icon-only plus to open a browser tab. Show the close button on the active tab and route Command+W to that tab while the right sidebar is in use. Hide the right sidebar when the last tab closes and open New tab when the user explicitly reopens it. Align file search paths beside their icons. Use the SVGL React package for recognized file types where available. Move files between Staged and Unstaged on click. Serialize Git index writes in the background and reconcile the rows against Git status. Show Git failures inline in Changes or the Git menu.
- Keep new-session mode and account/model defaults in project settings. Open project settings from the sidebar project menu.
- Preserve the project sidebar width when opening Settings. The workspace and Settings share the title bar surface.
- Expanding or collapsing a sidebar project preserves the active chat. Deleting a project requires confirmation and leaves its folders on their computers.
- Keep delegated chats out of sidebar lists. Open them from their parent in the right pane.
- List all registered projects in the sidebar. Keep groups collapsed by default and remember open groups and chat pins on the device. Use a background-only highlight for hovered chat rows and preserve it while their context menu is open. Anchor the chat context menu beside the row. Preload Git status for visible chats and keep the last known icons during refresh. Show one chat preview at a time and switch it immediately when another row is hovered. Keep the card open while the pointer moves onto its PR links. Close it when the pointer leaves both the row and the card. Use sidebar chat typography and a single fading title in the adjacent card. Show the last run’s device and model, feature branches, and PR links from the chat and its side chats. Color Git icons by PR state. Show pinned chats above Projects with the project name beneath each title. The titlebar project name opens its new-session draft. Show the project menu and new-session action on hover or focus. Put rename and folder actions in the three-dot menu and share the dialogs with project settings.
- Offer reversible sidebar archiving and mark temporary chats. Start their configured lifetime on first send and defer removal during active runs, outstanding delegated work, and ready or held continuations. Clear the expiry only after deletion succeeds.
- In the sidebar, replace a chat’s timestamp with the Helios activity mark while it or one of its side chats is running.
- Keep unsent new-session drafts in the renderer's local view state. Register the chat with the hub when the user sends the first turn. Send attachments through the hub artifact store and honor the selected agent's media capabilities.
- Scope provider commands and skill suggestions to the selected agent and its execution route. Offer Antigravity’s native `/plan` when the ACP command list omits it. Use `/side` for side chats and `/` for provider shortcuts and Codex skills. Offer supported Codex Fast and Plan toggles inline and preserve the rest of the draft when selected. Search all project roots for visible, non-ignored files and folders for `@mentions`. Rank matching staged, unstaged, untracked, and recently edited files first. List folders before the remaining files and let their chevrons browse their contents. Keep the original computer, root, and path in the reference. Computer mentions follow normal composer submission and queueing.

## Repository map and READMEs

| Location | Responsibility |
| --- | --- |
| [`src/app`](src/README.md) | Desktop navigation, project and computer selection, and pane composition. |
| [`src/features`](src/README.md#renderer) | Conversations, sessions, hub connection, settings, terminal, and workbench. |
| [`src-tauri`](src-tauri/README.md) | Native window, local project and Git commands, terminal processes, and preview webviews. |
| [`hub`](hub/README.md) | Persistence, Codex accounts and runs, imports, team coordination, and connected computers. |
| [`docs/device-workspaces.md`](docs/device-workspaces.md) | Setup and routing for a project with checkouts on several computers. |

Expose cross-feature renderer imports through the owning feature’s `index.ts`. Keep lazy entrypoints separate when importing them would load a heavy dependency. Style components with Tailwind classes in their implementation. Use named variants for reusable appearances and local class constants for repeated groups. Reserve CSS modules for generated Markdown, syntax highlighting, and xterm internals. Parents own layout through their own markup. Global CSS holds framework setup, fonts, base rules, and theme tokens. Keep generic UI in shared components and keep product behavior with the feature that owns it. Preserve wire contracts when moving code, including paths used by compiled device packages and subprocesses.

Group related renderer files by responsibility within larger features. Use PascalCase for renderer feature directories, named subfeatures, and first-party component files. Use folders such as `components/` and `hooks/` when they clarify a feature's structure. Use camelCase for renderer hooks and helpers and hub TypeScript and JavaScript modules, kebab-case for `components/ui` primitives, and snake_case for hub Python helpers. Keep entrypoints such as `main.tsx`, `index.ts`, and `server.ts`.

Keep changes for Helios-specific appearance in custom components. Use the existing props of primitives in `src/components/ui`.

Give each meaningful package and feature a concise README. When adding or materially changing a module, update the owning README with its purpose, responsibility, main flow, and any setup people need. Keep the README about current behavior and link to related owners.

When a change affects behavior, workflow, setup, or project rules, update AGENTS.md and the relevant feature guides and READMEs in the same change. Check each document against the implemented behavior and keep it current.

## Working with the user

- Respect the requested mode and scope. Clarify choices that would materially change the outcome. Follow explicit current instructions when they override repository defaults.
- Break large plans into granular, independently reviewable phases. Keep unrelated work separate and report what was actually verified.
- Inspect the branch and working tree before editing. Preserve unrelated work and respect exclusions. Commit, push, deploy, or open a PR only when requested. Prefer granular commits and use the GitHub connector for GitHub operations.
- Create or run tests and use browser or computer automation only when requested. Run `npm run lint` only when explicitly requested. Use targeted compilation, syntax and diff checks for ordinary changes. Report live verification only when it was performed.
