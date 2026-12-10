# Helios workspaces

**Project**
A shared Helios record that groups chats and one or more folders. Its folders can belong to different repositories and computers. The project keeps the same identity when the user switches folders.

**Project folder**
A directory registered to a project on a particular computer. Each folder keeps its own files and, when it contains a Git checkout, its current branch and uncommitted changes.

**Execution checkout**
The working directory recorded for a turn. A normal Codex Build turn can also use native tools in the other registered folders on its computer. Each file in Changes keeps its originating checkout, and the Git menu selects a repository for its own actions.

**Chat**
The shared conversation in a Helios project. It can contain turns from several participants and linked history.

**Participant**
An agent’s binding to a native session in a shared chat. Codex reuses the same binding across folders, models, and reasoning levels on the same account and computer. Each run records where it worked. Following the active agent opens that checkout, including a chat worktree or an isolated worker worktree.

**Native session**
The provider-owned conversation bound to a participant. Its identity belongs to the original provider account.

**Run**
One managed execution of an agent turn. It has a specific participant, account, computer, and working folder.

**Handoff**
The transition to another account or computer and the attributed shared context supplied to its participant. Returning to a compatible Codex session supplies intervening messages and workspace changes.

**Delegated chat**
A linked chat on a recorded checkout. Each delegated request has its own run and returns a result to the parent. Related follow-ups can continue in the same chat and native session. Opening it shows its transcript in the parent’s right-hand workbench or in a tab on the parent’s side in split view.

**Linked history**
A source conversation Helios associates with a project. The source retains its original account and session identity.
