# Get started with Helios

[User guide](README.md)

Open a project, choose an account and model, and send a turn. The same workspace shows the conversation, project files, changes, terminal, and preview.

## Start the desktop

For a development checkout, install the tools listed in the repository setup guide, then run the following from the repository directory. [Local setup](../../README.md#run-helios-locally)

```sh
npm ci
npm run tauri dev
```

Tauri development mode starts the hub and connects the desktop to it. If you start the hub separately, open **Settings → Connections** and enter its access token. [Standalone hub setup](../operations/hub-and-recovery.md#start-a-standalone-hub)

## Connect an account

Open **Settings → Agents** and choose the computer where that account lives.

| Agent | How to connect |
| --- | --- |
| Codex | Use **Local Codex** to reuse the detected login. For another account, add a separate connection and finish **Sign in**. |
| Cursor | Use the detected Cursor CLI login, or add a separate account with an API key. |
| Antigravity | Add an account, install the managed CLI or set its executable path, then configure and complete sign-in. |

Use **Check sign-in** if models have yet to appear. [Detailed account setup and troubleshooting](accounts-and-models.md)

## Open a project and send a turn

1. Choose **Open project** and add your folders from this computer, a connected SSH device, or both. Browse any registered folder in Files and use the title bar to choose where an agent runs. To bring in existing provider chats, open the project, then import its history from Settings. [Open linked history](agents-and-chats.md#open-linked-history)
2. Open the model picker in your new session. Select a provider on the left and a model under the desired account on the right.
3. Check **Runs on** in the composer. For a first local turn, use **This computer** in the titlebar.
4. Choose a mode and send a prompt. Follow elapsed time beneath the agent’s name and individual actions beneath the relevant paragraphs. Expand the timer for task history. Answer questions and respond to approval cards where they appear.

For example, send this prompt with a Codex model in **Read-only Plan**.

> Find where the sign-in page validates its form. Explain how you would add field-level errors and list the files you expect to change.

When you are ready for edits, use **Build** or the implementation action on a proposed plan. Open **Changes** in the workbench to check the result. Cursor and Antigravity show their own modes when advertised by the CLI. [Modes and permissions](agents-and-chats.md#choose-a-mode)

## Set a project default

In **Settings → Projects**, edit the project and open **Agents**. Choose the computer and agent account, then select a model. [How project defaults work](accounts-and-models.md#set-a-project-default)

## Continue from here

- [Choose accounts, models, and project defaults](accounts-and-models.md)
- [Switch models or providers in the same chat](agents-and-chats.md#switch-agents-in-the-same-chat)
- [Connect a project checkout on a second computer](../device-workspaces.md)
- [Delegate changes and review a worker patch](collaboration.md)
