# Accounts, models, and project defaults

[User guide](README.md)

In a new chat, the computer selector determines where the first turn will work. In an idle top-level chat, selecting another computer [moves the chat and its code](../device-workspaces.md#continue-a-chat-on-another-computer-with-its-code). The model picker determines which account and model will run that turn. An account owns a login and a set of native conversations. The same model name under two accounts represents two ways to run it, each with its own history and subscription.

The picker's left rail lists only providers and accounts connected on the selected computer; when no agents are connected there, the rail is hidden and **Open Agent Settings** links to setup. When a provider has multiple accounts, choose its account by the badge under the provider icon. The composer displays the account name before the model, for example `Work · GPT-6.2-Sol`, and shows reasoning effort beside it when supported.

## Connect the account on the right computer

Open **Settings → Agents** and choose **This computer** or a connected device. Choose **Add agent** in the Accounts header to connect an agent. Expand an account row to manage sign-in or its location.

| Provider | Setup path | When to add another account |
| --- | --- | --- |
| Codex | Use the detected **Local Codex** login, or add an account and choose **Sign in** to open browser OAuth. **Use device code** is also available. | Use **Add agent** to give another login its own account home. |
| Cursor | Use the detected CLI login. **Agent setup** lets you point Helios to an installed CLI. | The existing CLI login is shared on that computer. Supply a separate API key when you need another account identity. |
| Antigravity | Use the detected native login or select the detected CLI and choose **Sign in** to create a managed profile. **Settings → Updates** can install a managed CLI for that computer. | Each managed account has a private profile. Google sign-in can accept a browser code, including for a device-owned account. Cloud sign-in methods may require a project and location. |

On **This computer**, enter an **Existing Codex home folder** when adding an account to reuse its native login. For an existing connection, use **Account location → Change location** before it has native chats. Helios uses the permissions and credential store of the macOS user running it.

For capabilities, executable overrides, supported versions, and authentication methods, use the [hub account reference](../../hub/README.md#accounts-and-source-chats) and [Cursor and Antigravity setup](../../hub/README.md#cursor-and-antigravity).

For both local and device accounts, **Sign in** opens the browser on the desktop. Use **Copy link** if you need your work browser profile. On a connected Linux computer, the device-owned runtime completes authorization and keeps credentials and native history on Linux. [Set up a device](../device-workspaces.md#create-a-project-from-local-or-ssh-folders)

## Connect any ACP agent

In **Settings → Agents**, select the computer where the agent should run. Choose **Add agent**, then select **Other ACP agents** under **Coding agent**.

- **Installed agents** lists supported ACP commands found on that computer. Select **Connect** beside one, or **Scan for installed agents** after installing a CLI.
- **ACP Registry** installs other agents. Helios uses a matching binary first, then an exact npm package if npm is available, then an exact Python package if uv is available. It verifies published checksums and activates the release only after the agent answers ACP initialization. Extracting zip archives on Linux uses Python 3.
- **Custom command** connects an executable already on that computer. Enter its absolute path or command name and any arguments as a JSON array of strings, such as `["acp"]`. Helios passes each argument literally.

To sign in, open the account and choose one of the methods the agent advertises. Browser links open on the desktop. Terminal sign-in opens the agent’s own login in a terminal on the selected computer, which requires Python 3 there. API keys are saved in macOS Keychain or Linux Secret Service on the account’s computer.

Select an **ACP** account and its model in the composer. Available modes, reasoning effort, commands, and attachments depend on what that agent advertises. The agent uses its own tools for files and commands, and its permission requests appear in the approval card.

Use **Settings → Updates** to install the latest registry release for an account. An unsuccessful update leaves the previous version active. Update older paired devices to enable ACP setup. If the agent supports native session listing and loading, use **Settings → Imports** to add its conversations. If an agent can neither resume nor load sessions, Helios starts a fresh native session in the same chat with recent quoted history.

## Set a project default

In **Settings → Projects**, edit the project and open **Agents**. Choose a computer with a registered folder and an account, then select a model. Choose **Inherit app default** to clear that computer’s project override. Set **Default agent mode** on the same project page for new Codex sessions.

For example, you can set your local Cursor account as the default on your laptop and a device-owned Codex account as the default on **Dev Linux**. When you create a chat on Dev Linux, the composer starts with the Linux choice. Existing chats retain their selections and native bindings.

The project default is stored with the account as well as the model. If a different account offers the same model name, Helios still treats it as a different choice. When a saved project default becomes unavailable, select an available account and model in the composer. To repair the default for future chats, update the project setting as well.

## When a model or account is missing

| What you see | What to check |
| --- | --- |
| An expected provider or model is missing from the picker | Confirm the computer in the titlebar and the account under **Agents**. Refresh detection or finish sign-in. |
| The project default says **Default unavailable** | Check that the saved account still exists on the selected computer and still offers that model. Keep the draft and choose another option in the composer. |
| Two participants use the account you want | Keep the current participant when it is the one you intend to resume. If Helios asks you to choose, select the participant with the native conversation you need. |
| The model works, but a mode or command is absent | For ACP accounts, Helios checks the selected model for advertised modes and reasoning levels. The slash menu uses commands advertised by the active native session when available. Other controls depend on the account and execution route. |
| The account that owns an earlier chat was renamed or removed | A display-name change leaves the account identity intact. A removed account can be restored with **Undo** when offered. Reconnect the original account for native continuation, or choose another participant for a handoff. |

Next, [switch agents and continue a chat](agents-and-chats.md).
