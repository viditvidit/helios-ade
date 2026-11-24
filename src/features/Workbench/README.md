# Workbench

[`index.ts`](index.ts) exposes [Workbench](Workbench.tsx) and supporting workspace controls. The workbench opens files, Git changes, plans, browser previews, and side chats in tabs. Files browses and searches every registered local and SSH folder and shows the active worktree. [ProjectRoots](projectRoots.ts) shares root identity and access with the composer. File tabs keep their computer and root when paths overlap. Changes groups checkouts on the selected computer under one count, search, and refresh control. Diffs and Git index operations use the row’s computer and root. Changes moves each file between Staged and Unstaged as soon as you click. Index writes run serially, and the next Git status read confirms the result. Each file’s index control becomes available again after confirmation or failure. A failed status read shows an error in the affected checkout. Failed Git actions use the desktop toast.

A relative link in a Markdown preview opens a file from the original root in a Workbench tab. Heading fragments scroll to the destination section.

Each chat remembers workbench visibility, width, and expanded folders. Recently visited tabs also retain their file view options and scroll positions. Recent text previews are cached by computer, root, path, and read options. Reopening a preview displays its cached text while a fresh read checks for edits. Use the refresh control to read the file again.

Choose **+** to open a browser tab. The Preview tab accepts HTTP and HTTPS URLs, local development server addresses, and search queries. The last address is saved with the tab.

The titlebar Git menu opens the repository’s actions directly for a single repository and offers a repository choice for several. The choice applies only to Git actions. With a signed-in GitHub CLI on its computer, branches can show open, draft, merged, and closed states from the latest 500 pull requests on the GitHub origin.

[Sessions](../Sessions/README.md) owns tab state. The [native shell](../../../src-tauri/README.md) serves local file, Git, and preview operations. The [Hub feature](../Hub/README.md) routes the same requests to a remote workspace when selected.
