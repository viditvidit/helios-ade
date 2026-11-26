# GitHub

Open **GitHub** in the left rail to see **Code review** across registered projects. Switch to **Issues** from the same sidebar. Both are also available from the command palette. Search titles and descriptions or paste a GitHub item link. Use **Inbox settings** to narrow by project, change the filters, and save them on this desktop. A repository appears once when several checkouts provide access. Items use the verified GitHub account on the checkout’s computer. Use `gh auth login --hostname github.com` on the hub computer for local checkouts. For SSH checkouts, sign in from **Settings → Devices** and install the current runtime from **Settings → Updates**. [Device sign-in](../../../docs/device-workspaces.md#sign-in-to-github-on-a-device)

The settings popover opens to the right of the inbox when there is room. Its dropdowns share the bordered triggers and inset option highlights used for source remotes and merge methods. If a GitHub source fails to load, expand its details in the inbox to see the checkout or repository, the reason, and **Retry**. Project folders without GitHub remotes are skipped.

**Settings → Git → Pull request view** remembers your choice. **Review status**, the default, groups the current page by action needed, including failed checks, requested changes, and direct review requests. **My work** groups PRs you opened, PRs waiting for your review, drafts, and other PRs. **Recent** keeps one list in the selected sort order, which defaults to last updated. **Inbox settings** can also change the view.

## Open a reference from a reply

Select **PR #42**, **issue #17**, **owner/repo#42**, or a hash following “commit” in an agent reply. GitHub URLs and Markdown links open the same readers. Helios uses the computer and checkout recorded for that reply. If the checkout has several GitHub repositories, a linked repository supplies the context or the reader asks you to choose one. Return with **Chats**.

For an SSH checkout, update its device runtime in **Settings → Updates** to enable direct commit and numbered-reference lookup. A repository commit opens its message and changed files directly. A PR commit URL opens **Changes → Commits** at that revision. **Open on GitHub** opens the destination in your browser.

## Work from an issue or pull request

Select **Work on issue** or **Work on PR** in the **Actions** menu to fill a new chat draft with a link and quoted GitHub context. **New worktree** prepares an isolated checkout on first send. An issue starts from the source checkout’s commit. A pull request starts from its displayed head. The chat keeps that worktree and computer on later turns. Use **Link to current chat** to attach the item to a saved chat. Issue details support comments, labels, assignment, and reopening or closing the issue.

Commit in the Git menu, then choose **Create pull request**. Pick the source remote and target branch, push the displayed commit, and edit the title and description. A linked issue in the same repository supplies an editable closing reference. You can publish a draft PR. A PR created from a saved chat appears with its linked items.

## Review and merge

**Summary** shows the PR description, activity, reviewers, and checks. Use **Ask about this PR** to draft a chat with its context. The plus beside **Reviewers** opens a popover for GitHub usernames and organization/team names. **Changes** contains files and commits. Select a commit to read the message and inspect its changed files in Helios. In the PR diff, mark a file viewed or select a line to draft a comment or ask the agent about the code. The **Review** popover submits a comment, approval, or request for changes. Review drafts stay on this desktop. If the head or base moves, select the latest revision and move affected comments.

Opening a pull request starts loading its checks, changed-file patches, commit list, and the first commit’s diff in the background. The reader reuses these results from memory when switching items or tabs. **Refresh** fetches current GitHub data. GitHub writes invalidate cached results for the affected repository.

Select **Merge…**, choose an enabled method, and confirm the displayed commit and target branch. If the head changed, Helios reloads the PR for review. Branches with a merge queue link to the PR on GitHub. If GitHub failed to confirm a write, refresh and inspect the item before clearing its receipt. If Git worktree preparation was interrupted, retry the send to recover a verified checkout or inspect and reconcile the operation in **Settings → Devices**. **Settings → Git** sets the defaults for using a worktree, creating draft PRs, and selecting a merge method.

### Reply and edit

In **Summary → Activity** and **Changes → Files**, each file discussion shows its path and line once. Replies share the original finding’s card. Select the quoted excerpt beneath a reply’s author to jump to the comment it answers. Choose **Reply to thread** below the discussion to respond. Replying to a general comment or review summary opens a conversation comment with an editable link back to the original. **Post reply** publishes the draft.

Use **Edit** beside the PR summary or issue description to change its title and Markdown. Comments and submitted review summaries have an **Edit** action when GitHub grants the selected account permission. **Save changes** updates the original. If the text has changed since you opened it, Helios keeps your draft and asks you to reopen the latest version. For SSH work, update the owning device runtime in **Settings → Updates**.

## Watch a pull request

From a saved chat that has run on the PR’s checkout, choose **Actions → Watch PR**. Select events and enter the prompt to run. Check the displayed computer, checkout, model, and permissions. The hub checks the PR about every two minutes while running. New events wake the saved chat, and pending events wait for its checkout and an available run slot. The control shows connection and admission issues. Choose **Stop watching** to remove the watch.

[Hub routing and storage](../../../hub/README.md#github-workspace)
