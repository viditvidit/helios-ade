# Helios workspaces

**Project**
A shared Helios record for a repository and its chats. One project can have a checkout on each of several computers.

**Project folder**
The checkout linked to a project on a particular computer. Its files, current branch, and uncommitted changes belong to that checkout.

**Chat**
The shared conversation in a Helios project. It can contain turns from several participants and linked history.

**Participant**
An internal binding between a chat, account, native session, and working folder. Following the active agent opens that folder, which can be a worker’s isolated worktree.

**Native session**
The provider-owned conversation bound to a participant. Its identity belongs to the original provider account.

**Run**
One managed execution of an agent turn. It has a specific participant, account, computer, and working folder.

**Handoff**
The attributed context a participant receives from work already recorded in the shared chat.

**Delegated chat**
A linked chat with its own run and checkout that returns a result to its parent.

**Linked history**
A source conversation Helios associates with a project. The source retains its original account and session identity.
