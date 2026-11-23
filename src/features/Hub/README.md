# Hub connection

[HubWorkspace](HubWorkspace.tsx) wraps the desktop shell and connects it to the loopback hub. The client implements the shared workspace runner and supplies snapshots, runs, source chats, and device operations. The packaged macOS app starts its bundled hub and connects over authenticated loopback. Connections also accepts a standalone hub token for a custom data directory. The desktop can open projects and save drafts before connecting.

Resuming a linked local Codex chat binds its native session through the hub. The source reader supplies the original transcript and the runner supplies new turns.

This feature supplies the connection, agent, import, device, and project panels to Settings. It routes workbench requests to the selected local or remote workspace and shows runtime approval and recovery controls. Agent settings discover the installed CLIs and open provider sign-in in the desktop browser. Local Codex accounts can use a user-specified home, with location changes limited to connections without native chats. The selected account’s computer completes authorization and returns its sign-in status. The [hub service](../../../hub/README.md) owns persisted accounts, sessions, receipts, and device connections. The device list shows each connected computer’s GitHub CLI account. Expand a device to sign in with a one-time code, open GitHub in the system browser, or check the account again. Agent questions display answer choices and their descriptions in a vertical list, with a separate entry for a custom answer.

The runtime client looks up enabled Codex skills for the composer and sends native goal, compaction, and review requests through the ordinary run queue. Fast uses the selected model’s advertised service tier. The runtime client also supplies saved ACP command lists for the selected account, chat, and checkout when switching agents.

[ProjectSettings](ProjectSettings.tsx) groups registered folders by computer. The shared [folder dialog](ProjectFoldersDialog.tsx) reviews a batch of local folders and remote paths from the sidebar or Settings. It verifies paths through the hub when connected and confirms the additions after the project is saved. The Computers tab can watch app ports and show the receiving address for a preview on a linked computer. [Preview tunnel usage](../../../features.md#preview-tunnels-for-cross-device-testing)

[ProjectAgentDefaults](ProjectAgentDefaults.tsx) stores an account-qualified default model per computer in the hub snapshot. The workspace client routes files, terminals, skills, and runs to the chosen folder. Imports checks available history when Settings opens. **Import chats** links that history to registered projects. The provider stays responsible for its source history.

The device workspace carries the registered project identity for new-session drafts, so files, Git, terminals, and previews resolve the selected remote folder before the first turn creates a chat.

The model catalog loads independently of saved chats. The composer checks model availability after the hub returns its first compatible catalog.

[HubUsage](usage.ts) prefetches quota data after the first catalog request and keeps it in memory for the connection. Catalog updates reconcile connected accounts while preserving unchanged quotas and checking newly available accounts. The runtime client queues a check for the responding account when a run completes. Results update the cache in the background, and Settings reads the same snapshot across tab switches.
