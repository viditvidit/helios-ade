# Sessions

The project sidebar expands projects independently of the active chat. Select a chat to open it, or use the project menu to delete a project and its saved Helios chats after confirmation. New session uses Command+N on macOS and Control+N elsewhere. The new-session heading shows the current project and lets you select another project for the draft.

[`index.ts`](index.ts) exposes session list and menu controls, types, and helpers. [`workspaceState.ts`](workspaceState.ts) defines how projects, drafts, chat tabs, and workbench tabs are updated and restored.

The desktop shell owns the active selection and calls the session helpers when a user opens a project, switches chats, or edits a draft. Click a project row in the [sidebar](../../app/ProjectSidebar.tsx) to expand or collapse its chats. Pinned chats appear first. Use the project's three-dot menu to rename it or add folders. Device preferences keep the open groups and pins across launches. With a hub connection, the [hub](../../../hub/README.md) supplies shared project and chat state.

Attached chats open in their parent’s workbench when the parent is available in the same project.

## Side chats

Side chats store their Helios parent ID in the same project. They open in the parent’s workbench. Linked Codex side chats continue to resolve their parent by source identity. Deleting a parent preserves its Helios side chats as separate sessions.

Spotlight groups commands above chats and shows keyboard shortcuts below the results.
