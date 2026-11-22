# Workbench

[`index.ts`](index.ts) exposes [Workbench](Workbench.tsx) and supporting workspace controls. The workbench opens files, Git changes, plans, browser previews, and side chats in tabs. It uses the active workspace to read files, search, and perform Git operations.

A relative link in a Markdown preview opens a file from the current folder in a Workbench tab. Heading fragments scroll to the destination section.

The Preview tab accepts HTTP and HTTPS URLs, local development server addresses, and search queries. The last address is saved with the tab.

[Sessions](../Sessions/README.md) owns tab state. The [native shell](../../../src-tauri/README.md) serves local file, Git, and preview operations. The [Hub feature](../Hub/README.md) routes the same requests to a remote workspace when selected.
