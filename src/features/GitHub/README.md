# GitHub

Open **Issues** or **Pull requests** in the project sidebar or command palette. Choose a project checkout and a GitHub.com remote. The inbox shows the active GitHub CLI account on that checkout’s computer. Search titles and descriptions, filter the list, or save a view on this desktop. Use `gh auth login --hostname github.com` on the hub computer for local checkouts. For SSH checkouts, use **Settings → Devices** to sign in and **Settings → Updates** to install the current device service. [Device sign-in](../../../docs/device-workspaces.md#sign-in-to-github-on-a-device)

## Work from an issue or pull request

Select **Work on issue** or **Work on PR** to fill a new chat draft with a link and quoted GitHub context. **New worktree** prepares an isolated checkout on first send. An issue starts from the source checkout’s commit. A pull request starts from its displayed head. The chat keeps that worktree and computer on later turns. Use **Link to chat** to add more items to a saved chat. Issue details support comments, labels, assignment, and reopening or closing the issue.

Commit in the Git menu, then choose **Create pull request**. Pick the source remote and target branch, push the displayed commit, and edit the title and description. A linked issue in the same repository supplies an editable closing reference. You can publish a draft PR. A PR created from a saved chat appears with its linked items.

## Review and merge

Open a PR to see its summary, recent activity, checks, commits, and changed files. Request reviewers in Summary. In Files, mark files viewed, select a diff line to draft a comment, or choose **Ask agent about this line** to start a chat with the code and its revision. A partial patch links back to GitHub for review. The desktop saves added line comments, the review summary, and the selected decision. If the head or base moves, choose the latest revision and move affected comments before submitting.

Choose an enabled merge method and confirm the displayed commit. If the head changed, Helios reloads the PR for review. Branches with a merge queue link to the PR on GitHub. If GitHub failed to confirm a write, refresh and inspect the item before clearing its receipt. If Git worktree preparation was interrupted, retry the send to recover a verified checkout or inspect and reconcile the operation in **Settings → Devices**.

## Watch a pull request

From a saved chat that has run on the PR’s checkout, choose **Watch PR**. Select events and enter the prompt to run. Check the displayed computer, checkout, model, and permissions. The hub checks the PR about every two minutes while running. New events wake the saved chat, and pending events wait for its checkout and an available run slot. The control shows connection and admission issues. Choose **Stop watching** to remove the watch.

[Hub routing and storage](../../../hub/README.md#github-workspace)
