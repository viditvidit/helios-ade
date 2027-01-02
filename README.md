# Helios

Helios is a desktop workspace for working with coding agents. Open a project, keep its chats and drafts together, and inspect files, changes, terminals, and previews alongside the conversation. Connect the Helios hub to run Codex, Claude Code, Cursor, Antigravity, or another ACP agent with the account and checkout you select.

## Download

Get the latest macOS build (Apple Silicon) from [Releases](https://github.com/viditvidit/helios-ade/releases). Early releases are marked as pre-releases. Each person signs in with their own agent accounts in **Settings → Agents**.

1. Download `Helios-macos-arm64.dmg` and drag **Helios** to **Applications**.
2. Open Helios. Builds aren't notarized yet, so macOS says it can't verify the app. Close that dialog, open **System Settings → Privacy & Security**, and choose **Open Anyway** next to the Helios message. You only need to do this once per version.

The download is for Apple Silicon Macs. On an Intel Mac, build Helios from source with the steps below.

## Open Helios in a browser

The [`helios` npm package](npm/README.md) opens a folder in the browser from a terminal, without the desktop app. It is not published yet. To build it, run `npm run build:npm`, then see [Releasing](docs/operations/releasing.md#npm-package).

## What Helios can do

- Organize projects and chats, switch between Plan and Build, and respond to approvals and questions as work runs.
- Import agent history from your computer or a connected SSH computer. Imported Codex, Claude Code, Cursor, and Antigravity chats continue their original native session.
- Give a shared chat several agent participants. Delegate work to isolated worktrees and review the resulting changes before integrating them.
- Link a project to checkouts on other computers and choose where an agent works. Each device can use its own provider accounts.

## How the project is organized

| Directory | What it owns |
| --- | --- |
| [`src`](src/README.md) | React renderer, workspace shell, and user-facing features. |
| [`src-tauri`](src-tauri/README.md) | Native desktop window, local files and Git, terminals, and preview webviews. |
| [`hub`](hub/README.md) | Loopback service for persistent chat state, agent accounts and runs, and connected devices. |
| [`npm`](npm/README.md) | Manifest, entrypoint, and README of the npm package that opens Helios in a browser. |

The renderer uses Tauri commands for local workbench operations. For managed chats, it sends turns to the hub, which runs the selected agent and returns messages, activity, and approval requests. Drafts and window layout stay in the renderer’s storage.

Choose **Settings → General → Local Web → Open in browser** or run `helios web` to use the same live projects and chats in your browser. [Local Web sessions](features.md#local-web-sessions) explains sign-in and development builds.

## Run Helios locally

Install Node.js 24 or newer, Rust via rustup, and the [native Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform.

```sh
npm ci
npm run tauri dev
```

Tauri development mode starts and connects to the local hub on port 1421. Stop any manually started hub on that port before launching it. The desktop can keep drafts even if an agent account is unavailable. See the [hub guide](hub/README.md) for Codex compatibility, account setup, and standalone hub instructions.

Set `VITE_SHOW_DEVELOPMENT=true` in `.env` to show **DEVELOPMENT** in the Tauri development title bar. Otherwise, it shows **ALPHA**. Restart Tauri dev after changing the file.

Mac builds include [high refresh rate support](src-tauri/README.md#macos-refresh-rate) by default. Change it in **Settings → Appearance**. Helios uses a private WebKit API for this feature and targets direct macOS distribution.

Build the renderer with `npm run build`. On an Apple Silicon Mac, use an arm64 Node.js 24 distribution with its `LICENSE` and run `npm run tauri build -- --bundles app`. The app includes that Node executable and its license with the hub. Open **Helios.app** to start the hub and connect automatically on port 1422 using state in `~/.helios/hub`. Tauri dev uses port 1421 and its own copy of that state in `~/.helios/hub-dev`, made on its first start, so you can run both at once.

Local builds use ad hoc signing. To share outside the build Mac, install your Developer ID Application certificate in the build Mac’s keychain, set `APPLE_SIGNING_IDENTITY` to that identity, and configure Tauri notarization credentials. Build on the recipient’s target architecture or cross-build using an architecture-matched Node runtime. Each recipient selects their own provider accounts in Settings. [Tauri macOS signing and notarization](https://v2.tauri.app/distribute/sign/macos/)

## Read more

- [Helios documentation](docs/README.md)
- [Feature guide and cross-device preview examples](features.md)
- [Work on a project across computers](docs/device-workspaces.md)
- [Helios terminology](GLOSSARY.md)
- [Third-party asset notices](public/third-party-notices.txt)

The desktop controls use shadcn/ui.

## Contributing

Feature ideas start in [Discussions](https://github.com/viditvidit/helios-ade/discussions/categories/ideas), and bugs go in [Issues](https://github.com/viditvidit/helios-ade/issues/new/choose). Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request, and report security problems as described in [SECURITY.md](SECURITY.md).

## License

Helios is released under the [MIT License](LICENSE). The license covers the code, not the Helios name or logo; see the [trademark policy](TRADEMARK.md).

## Third-party notices

Helios includes Tauri, which is distributed under the following license.

MIT License

Copyright (c) 2019 - 2022 Tauri Programme within The Commons Conservancy

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
