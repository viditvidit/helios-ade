# Hub connection

[HubWorkspace](HubWorkspace.tsx) wraps the desktop shell and connects it to the
loopback hub. The client implements the shared workspace runner and supplies
snapshots, runs, source chats, and device operations. The desktop can still open
projects and save drafts before connecting.

This feature supplies the connection, agent, import, device, and project panels
to Settings. It routes workbench requests to the selected local or remote workspace
and shows runtime approval and recovery controls. Agent settings expose Cursor
CLI sign-in and Antigravity runtime installation, account setup, and sign-in on
the selected computer. The [hub service](../../../hub/README.md)
owns persisted accounts, sessions, receipts, and device connections.
