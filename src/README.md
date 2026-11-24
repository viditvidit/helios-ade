# Renderer

The React renderer composes the desktop shell and owns the workspace UI. [`main.tsx`](main.tsx) mounts the router and preferences provider, then opens [HubWorkspace](features/Hub/HubWorkspace.tsx). The [app shell](app/Desktop.tsx) coordinates navigation, project selection by stable ID, computer selection, execution checkout resolution, and workspace panes. The titlebar groups branch summaries by computer and Changes groups files by checkout. All registered folders appear in Files. The [project sidebar](app/Sidebar/ProjectSidebar.tsx) lists registered projects and keeps expansion and chat pins in device preferences. It excludes delegated chats from project, pinned, and archived rows. Its chat rows display the Helios activity mark for runs in the chat or its side chats. [Chat previews](app/Sidebar/ChatHoverDetails.tsx) stay open across the row and its card so you can reach PR links. Each project's new-session draft stays in the local view state until the first send registers a chat with the hub. The titlebar's workbench toggle saves one visibility preference for draft and started chats.

| Feature | What it owns |
| --- | --- |
| [Conversations](features/Conversations/README.md) | Composer, transcript, plan decisions, and delegation controls. |
| [Hub](features/Hub/README.md) | Hub connection, runtime UI, imports, and device access. |
| [Sessions](features/Sessions/README.md) | Project and chat state, tabs, and local persistence. |
| [Settings](features/Settings/README.md) | Settings navigation and desktop preferences. |
| [Terminal](features/Terminal/README.md) | Shell dock, input, and output. |
| [Usage](features/Usage/README.md) | Comparison of remaining subscription limits and reset times across agents. |
| [Workbench](features/Workbench/README.md) | Files, Git changes, search, and browser preview. |

Larger features group related components and their supporting hooks and helpers by responsibility. For example, find prompt editing in [Conversations/Composer](features/Conversations/Composer), device setup in [Hub/Devices](features/Hub/Devices), and file previews in [Workbench/Files](features/Workbench/Files). Desktop project navigation lives together in [app/Sidebar](app/Sidebar). Shared branding and model controls live in [components/Brand](components/Brand) and [components/Models](components/Models).

`components/ui` contains the UI primitives. Apply Helios-specific styles in custom components using the primitives' existing props. Reusable Helios controls live in `components`. [FadingText](components/FadingText.tsx) keeps titlebar and delegation previews on one line and fades them when the text overflows. `shared` holds the runner contract, cross-feature types, and preferences. `styles` holds Tailwind setup, fonts, base rules, and theme tokens. Use Tailwind utilities in the component that renders the markup. Use named variants for repeated appearances and local class constants when the same classes recur in a component. CSS modules are reserved for rendered Markdown, syntax highlighting, and xterm internals. The parent owns its layout and chooses the child’s public variants. Use refs or stable data attributes for browser geometry and focus. Export shared feature entry points through `index.ts`. Keep renderer feature directories and component files PascalCase and hooks and helpers camelCase.
