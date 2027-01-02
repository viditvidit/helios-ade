# Helios in your browser

Open a folder in Helios, a workspace for coding agents, from a terminal. Helios runs on your computer and uses the agents and sign-ins already installed there.

```sh
npx @helios/cli@latest            # the current folder
npx @helios/cli@latest ./project  # another folder
npx @helios/cli@latest serve      # print a one-time link instead of opening a browser
```

| Option | Result |
| --- | --- |
| `--port <number>` | Use a fixed port. The default is any free port. |
| `--help` | List the commands. |
| `--version` | Show the version. |

To install the command, run `npm install -g @helios/cli`, then use `helios`. To keep one version, replace `@latest` with it, such as `@0.1.0`. On macOS, opening a packaged Helios build already installs this launcher alongside the desktop commands in `~/.local/bin/helios`. If that directory is on your PATH, run `helios` directly. The desktop build uses its bundled runtime, so you can skip the global install. To open a folder named like a command, write its path, such as `helios ./serve`.

## Requirements

- Node.js 24 or newer.
- macOS or Linux. The package does not install on Windows.
- Git, and Python 3 for terminals.
- At least one coding agent, such as Codex or Claude Code. Connect it in **Settings → Agents**.

## Running and stopping

Helios listens only on `127.0.0.1`. Closing the browser tab leaves it running. Press Ctrl+C in the terminal that started it to stop it.

Links work once and expire quickly. Run the command again for a new one. While Helios is running, this opens the folder in the same hub instead of starting another.

Browsers keep drafts and layout per address, so a new port starts with none. Use the same `--port` each time to keep them.

## Your data

Chats and settings are stored in `~/.helios/hub-web`, separate from the desktop app. Nothing is copied from the desktop app, and provider credentials stay with each agent.

To remove Helios, stop it, run `npm uninstall -g @helios/cli` if you installed it, and delete `~/.helios/hub-web`. Deleting that folder also deletes your browser chats.

## How the package is built

In the Helios repository, this directory holds the manifest, the entrypoint and this README. `npm run build:npm` stages the package in `npm/dist` with [the staging script](https://github.com/viditvidit/helios-ade/blob/main/scripts/stageNpm.mjs). The launcher is [hub/webLauncher.ts](https://github.com/viditvidit/helios-ade/blob/main/hub/webLauncher.ts).
