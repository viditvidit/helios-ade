# Sessions

Session list and menu views live in [components](components).

The project sidebar expands projects independently of the active chat. Select a chat to open it, or use the project menu to delete a project and its saved Helios chats after confirmation. New session uses Command+N on macOS and Control+N elsewhere. The new-session heading shows the current project and lets you select another project for the draft.

[`index.ts`](index.ts) exposes session list and menu controls, types, and helpers. [`workspaceState.ts`](workspaceState.ts) defines how projects, drafts, chat tabs, and workbench tabs are updated and restored. The workbench restores existing tabs after a close and persists the empty state after the last tab closes, which hides the right sidebar. [Workbench parent selection](workbenchParent.ts) opens delegated chats beside their parent using the saved delegation receipt.

Archived chats are grouped at the bottom of the sidebar. Temporary chat expiry is tracked on the creating desktop and checked again on reopen. Running, queued, or unresolved delegated work keeps the parent chat available. Its expiry is cleared after the workspace saves the deletion.

Activity surfaces approvals, questions, live work, paused turns, and completed replies across projects. Only populated groups appear. Pause markers belong to the open window and survive a reload. After quitting Helios, previously paused turns appear as Stopped under Completed. The desktop also sends its window start time to the hub so previously stopped parents can be settled before navigation loads. A child’s outstanding work appears on its parent row and opens in the workbench. Completed replies show a single-line message preview when there is no other action. Project view retains its project groups, pins, and temporary chats.

The desktop shell owns the active selection and calls the session helpers when a user opens a project, switches chats, or edits a draft. Click a project row in the [sidebar](../../app/Sidebar/ProjectSidebar.tsx) to expand or collapse its chats. Hover or focus a chat to see its age, last-run device and model. Its card includes feature branches and GitHub PRs from the chat and its side chats. The card opens immediately on hover and stays open when the pointer enters its PR links. Visible sidebar rows preload PR icons. Activity shows the last linked PR, or the chat’s feature branch PR, beside its timestamp when GitHub reports a status. Open and draft PRs refresh about once a minute while visible. Closed and merged results stay cached for the workspace connection. Open PRs are green, merged PRs purple, closed PRs red, and drafts gray. Branches without a known PR use the branch icon. Pinned chats appear in their own section above Projects, labeled with their project. Use the project's three-dot menu to rename it or add folders. Device preferences keep the open groups and pins across launches. With a hub connection, the [hub](../../../hub/README.md) supplies shared project and chat state.

Attached chats open in their parent’s workbench when the parent is available in the same project. Workspace hydration upgrades saved tabs and draft keys. Saved project expansion keys switch to project IDs when the project registry provides them.

## Side chats

Side chats store their Helios parent ID in the same project. They open in the parent’s workbench. Linked Codex side chats continue to resolve their parent by source identity. Deleting a parent preserves its Helios side chats as separate sessions.

Spotlight groups commands above chats and shows keyboard shortcuts below the results.
