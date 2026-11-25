# Hub connection

The client and desktop connection sit at the feature root. [Agents](Agents) owns account controls, [Approvals](Approvals) owns requests and questions, [Chats](Chats) owns side-chat and source-transcript views, and [Workspace](Workspace) owns local and device checkout access. Settings panels live with [Devices](Devices), [Imports](Imports), [Projects](Projects), and [Updates](Updates).

[HubWorkspace](HubWorkspace.tsx) wraps the desktop shell and connects it to the loopback hub. The client implements the shared workspace runner and supplies snapshots, runs, source chats, and device operations. The packaged macOS app starts its bundled hub and connects over authenticated loopback. Connections also accepts a standalone hub token for a custom data directory. The desktop can open projects and save drafts before connecting.

[UpdateSettings](Updates/UpdateSettings.tsx) groups the device runtime, managed device Codex, and managed Antigravity by computer. It checks device health before displaying restart blockers and refreshes the catalog after installation.

Agents settings groups accounts and sign-in actions under the selected computer. Expand a row to manage an account or use the separate add-account bar.

Resuming a linked local Codex chat binds its native session through the hub. The source reader supplies the original transcript and the runner supplies new turns.

This feature supplies the connection, agent, import, device, and project panels to Settings. It routes file requests to the root that owns the file and routes Git to the chosen repository and starts terminals and previews in the working checkout. It also shows runtime approval and recovery controls. Agent settings discover the installed CLIs and open provider sign-in in the desktop browser. Local Codex accounts can use a user-specified home, with location changes limited to connections without native chats. The selected account’s computer completes authorization and returns its sign-in status. The [hub service](../../../hub/README.md) owns persisted accounts, sessions, receipts, and device connections. The device list shows each connected computer’s GitHub CLI account. Expand a device to sign in with a one-time code, open GitHub in the system browser, or check the account again.

[QuestionCard](Approvals/QuestionCard.tsx) handles Codex and ACP questions above the composer. It displays one question at a time and keeps answer drafts while the header chevrons or Left and Right arrow keys move between questions. **Continue** takes the user to the next unanswered question. Once every question has an answer, the card can send them together to the originating request. Choices use radio buttons or checkboxes and retain their descriptions. Codex offers a custom answer. Question and approval cards align their footer buttons to the right.

[AcpApprovalCard](Approvals/AcpApprovalCard.tsx) shows Cursor and Antigravity permission requests above the composer. It shows the command or action and any reported paths first. Long commands scroll inside the capped preview so the decision buttons stay visible. **Technical details** holds the provider payload and opens when the card lacks enough information to describe the action. The buttons use the choices supplied by the provider.

Codex approval requests use the same floating card and terminal-styled, syntax-highlighted command preview in main and side chats. The card identifies the computer and directory for direct project commands. A scoped Codex request shows the filesystem or network access being requested. **Allow for this turn** grants that access until the turn ends. Command approvals display native decisions, including session approval and **Always allow** for a proposed command prefix. **Request details** shows the exact rule. Approval actions remain tied to their originating run. [Runtime requests](Approvals/RuntimeRequests.tsx) shows one request per composer, with the chat’s own requests first and eligible hidden delegations in arrival order. Native plan reviews use the transcript’s plan buttons. A forwarded review shows the computer, thread, and a link to open the plan above the parent composer. A failed response returns the request when it is still pending. Question drafts and submission errors live in memory by request ID, so they follow the card between composers.

Permission cards and forwarded question cards show the originating computer and thread in their headers. `HubWorkspace` supplies the saved follow-ups and their controls to the composer. Edit withdraws the queued item through the same hub removal action as Delete, then restores its text as a draft. Steer sends the saved queue item ID and expected run ID to the hub and updates the dock and transcript together.

The runtime client looks up enabled Codex skills for the composer and sends native goal, compaction, and review requests through the ordinary run queue. Fast uses the selected model’s advertised service tier. The runtime client also supplies saved ACP command lists for the selected account, chat, and checkout when switching agents.

[ProjectSettings](Projects/ProjectSettings.tsx) groups registered folders by computer. The shared [project dialog](Projects/ProjectFoldersDialog.tsx) opens or creates a project and adds folders to existing projects. It uses the native local picker and the [SSH folder picker](Devices/RemoteFolderPicker.tsx), which selects the folder currently shown, starts at the SSH user’s home directory, and also accepts typed paths. The hub verifies folders on their owning computer before saving the registration. The Computers tab can watch app ports and show the receiving address for a preview on a linked computer. [Preview tunnel usage](../../../features.md#preview-tunnels-for-cross-device-testing)

The project dialog shows the selected folder list only when the selection spans multiple computers. Adding or editing folders closes the dialog after the save succeeds. Verification and save failures appear in the dialog.

[ProjectAgentDefaults](Projects/ProjectAgentDefaults.tsx) stores a project-wide Codex mode and an account-qualified default model per computer in the hub snapshot. The workspace client routes files, terminals, skills, and runs to the chosen folder. Imports checks available history when Settings opens. **Import chats** links that history to registered projects. The provider stays responsible for its source history.

The device workspace carries the registered project identity for new-session drafts, so files, Git, terminals, and previews resolve the selected remote folder before the first turn creates a chat.

Local Git mutations use the hub when connected so they share checkout locks with agent commands. If the hub rejects a duplicate project folder set, the dialog can show the error and accept a correction while subsequent saves remain available. A busy-chat conflict also defers automatic expiry and leaves the workspace save queue available.

The model catalog loads independently of saved chats. The composer checks model availability after the hub returns its first compatible catalog.

[UpdateSettings](Updates/UpdateSettings.tsx) offers **Recover runtime** for paired devices with an unavailable service. Recovery uses the regular runtime installer, which checks the device over SSH before replacing a release.

[HubUsage](usage.ts) prefetches quota data after the first catalog request and keeps it in memory for the connection. Catalog updates reconcile connected accounts while preserving unchanged quotas and checking newly available accounts. The runtime client queues a check for the responding account when a run completes. Results update the cache in the background, and Settings reads the same snapshot across tab switches.
