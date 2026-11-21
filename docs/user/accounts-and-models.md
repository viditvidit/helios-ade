# Accounts, models, and project defaults

[User guide](README.md)

The computer selector determines where the next turn will work. The model picker determines which account and model will run that turn. An account owns a login and a set of native conversations. The same model name under two accounts represents two ways to run it, each with its own history and subscription.

## Connect the account on the right computer

Open **Settings → Agents** and choose **This computer** or a connected device. Use **Detect again** after installing or signing in to a CLI outside Helios.

| Provider | Setup path | When to add another account |
| --- | --- | --- |
| Codex | Use the detected **Local Codex** login, or add an account and finish **Sign in** with the verification code. | Use **Add a separate account** to give another login its own account home. |
| Cursor | Use the detected CLI login. **Agent setup** lets you point Helios to an installed CLI. | The existing CLI login is shared on that computer. Supply a separate API key when you need another account identity. |
| Antigravity | Add an account, then use **Install or update Antigravity** or select a compatible CLI. Choose the sign-in method in **Agent setup**. | Each account has a private profile. Google sign-in can accept a browser code, including for a device-owned account. Cloud sign-in methods may require a project and location. |

For capabilities, executable overrides, supported versions, and authentication methods, use the [hub account reference](../../hub/README.md#accounts-and-source-chats) and [Cursor and Antigravity setup](../../hub/README.md#cursor-and-antigravity).

On a connected Linux computer, a device-owned account runs with credentials and native history on Linux. **Use local account** keeps the Codex login and session on the hub and sends file and tool operations to the Linux checkout through the Codex executor. [Set up a device](../device-workspaces.md#connect-and-map-a-project)

## Set a project default

In Settings, open the tab named for the project. Under **Default agent and model**, pick a computer with a mapped checkout, then choose a model under the account you want. Choose **Inherit default** in the picker to clear that computer's project override. The app default lives under **Settings → Agents → Default model**.

For example, you can set your local Cursor account as the default on your laptop and a device-owned Codex account as the default on **Dev Linux**. When you create a chat on Dev Linux, the composer starts with the Linux choice. Existing chats retain their selections and native bindings.

The project default is stored with the account as well as the model. If a different account offers the same model name, Helios still treats it as a different choice. When a saved project default becomes unavailable, select an available account and model in the composer. To repair the default for future chats, update the project setting as well.

## When a model or account is missing

| What you see | What to check |
| --- | --- |
| An expected provider or model is missing from the picker | Confirm the computer in the titlebar and the account under **Agents**. Refresh detection or finish sign-in. On a device using a local account, the executor route offers compatible Codex models. |
| The project default says **Default unavailable** | Check that the saved account still exists on the selected computer and still offers that model. Keep the draft and choose another option in the composer. |
| Two participants use the account you want | Keep the current participant when it is the one you intend to resume. If Helios asks you to choose, select the participant with the native conversation you need. |
| The model works, but a mode or command is absent | Modes, effort, Fast, and provider commands depend on the active account's capabilities and the execution route. The model picker and composer show the controls Helios can use. |
| The account that owns an earlier chat was renamed or removed | A display-name change leaves the account identity intact. A removed account can be restored with **Undo** when offered. Reconnect the original account for native continuation, or choose another participant for a handoff. |

Next, [switch agents and continue a chat](agents-and-chats.md).
