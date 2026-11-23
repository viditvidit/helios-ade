# Workbench

[`index.ts`](index.ts) exposes [Workbench](Workbench.tsx) and supporting workspace controls. The workbench opens files, Git changes, plans, browser previews, and side chats in tabs. Files browses and searches every registered local and SSH folder and shows the active worktree. [ProjectRoots](projectRoots.ts) shares root identity and access with the composer. File tabs keep their computer and root when paths overlap. Git uses the selected checkout.

A relative link in a Markdown preview opens a file from the original root in a Workbench tab. Heading fragments scroll to the destination section.

The Preview tab accepts HTTP and HTTPS URLs, local development server addresses, and search queries. The last address is saved with the tab.

[Sessions](../Sessions/README.md) owns tab state. The [native shell](../../../src-tauri/README.md) serves local file, Git, and preview operations. The [Hub feature](../Hub/README.md) routes the same requests to a remote workspace when selected.
