# Sessions

[`index.ts`](index.ts) exposes session list and menu controls, types, and helpers.
[`workspaceState.ts`](workspaceState.ts) defines how projects, drafts, chat tabs,
and workbench tabs are updated and restored.

The desktop shell owns the active selection and calls the session helpers when a
user opens a project, switches chats, or edits a draft. Local storage keeps drafts
and layout. With a hub connection, the [hub](../../../hub/README.md) supplies
shared project and chat state.

Attached chats open in their parent’s workbench when the parent is available in
the same project.
