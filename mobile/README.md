# Helios mobile

The Helios phone app, built with Expo. It pairs with the Helios hub on your computer and keeps working on a weak or missing connection.

## Run it

```sh
cd mobile
npm install
npm run ios
```

`npm run ios` opens the app in Expo Go on a simulator. Run `npm run typecheck` to check types.

### On your phone

1. Install Expo Go from the App Store and sign in.
2. On the computer, run `npx expo login` with the **same Expo account**. Expo Go refuses to open the project if the computer is signed out.
3. Run `npx expo start` in `mobile/`. Restart it if it was already running when you signed in.
4. With the phone on the same Wi-Fi, scan the QR code with the Camera app and allow local network access.

If Expo Go cannot load the app, allow incoming connections for Node in the macOS firewall, or run `npx expo start --tunnel`.

### Pair with Helios

In **Settings → Devices → Phones**, enable access on a trusted network and select **Show codes**. Scan the QR inside Helios or choose **Enter code manually** and enter the displayed IP with its port and all eight digits. You can also paste the copied link into the address field. Either method pairs one phone within two minutes.

Expo’s tunnel only loads the app. The phone must reach the gateway separately. Open `http://IP:PORT/mobile/v1/inbox` on the phone using the displayed address. “Pair this phone in Helios” confirms reachability without using a code.

This is a standalone npm package with its own lockfile, so Expo's pinned React versions never affect the desktop or its releases. Add packages with `npx expo install`, and keep `react-dom` on the same version as `react`.

## Structure

| Location | Responsibility |
| --- | --- |
| `app/` | Expo Router routes: pairing, the inbox, one status, a chat and a new chat |
| `src/pairing/` | Welcome screen, QR scanner, paste-a-link entry and `helios://pair` link handling |
| `src/inbox/` | Connection header line, computer tabs, status tiles, Activity and Projects grouping, memoized chat rows and swipe actions |
| `src/chat/` | Virtualized transcript, cached Markdown, native OpenUI renderer (`openui/`), `@mentions` menu and token rendering, model/mode/computer controls, approvals and questions, composer and per-chat drafts |
| `src/hub/` | The connection to the hub, saved chats and the outbox |
| `src/ui/` | Theme values from the desktop's `theme.css`, SVGL agent logos, icons, reduced-motion hook and shared controls |

Import portable modules from the desktop through `@helios/shared/*`, which points at `../src/shared`. Use only modules without DOM, Tauri or desktop React dependencies.

## Connection

`src/hub/` talks to the hub's phone gateway through the contract in `src/shared/phone.ts`. Screens only use what `index.ts` exports.

| File | Responsibility |
| --- | --- |
| `session.ts` | One authenticated socket. It never reconnects itself |
| `connection.ts` | The only owner of reconnects. Retries wait longer each time, up to a minute, and start at once when the network returns or the app opens |
| `outbox.ts` | Messages, new chats, and pin, completed and read changes, saved until the hub confirms them |
| `inbox.ts` | The hub's chat list with unconfirmed changes shown on top |
| `transcripts.ts` | One chat's saved turns, loaded pages and live run, merged by turn ID |
| `storage.ts` | SQLite for saved chats and the outbox, and the system keychain for the pairing token |

- Saved chats open without a connection. A reconnect asks only for what changed since the last position.
- When the app reopens, it checks the old socket and opens a second one beside it if the answer is slow. The first to answer wins.
- A command keeps its ID across retries, so a lost reply never sends a message twice. Each chat delivers in order.
- Stop, answers to approvals and delete need a live connection and are never saved for later, because the request may have changed by then.

## Behavior

- **Pairing** opens when unpaired, offering a QR scanner, manual code entry and link pasting. Opening a `helios://pair` link pairs immediately when unpaired and asks first when already paired. Pairing the same computer again keeps its chats, drafts and unsent messages. A different computer replaces them once it answers.
- **Chats** virtualizes the inbox with `FlashList`, supports pull to refresh, and filters by computer. The ⋯ menu switches between Activity and Projects (saved on the phone) and holds **Unpair** with confirmation.
- When not live for more than about a second, a single quiet status line appears under the **Chats** title with tap-to-retry (or **Retry** when an app is too old). If the phone was removed on the computer, **Pair again** opens pairing over the saved chats. Saved chats stay readable offline.
- In Activity, each tile opens the chats with that status. Pinned and recent open chats are listed below; completed chats stay behind their tile. In Projects, pinned chats lead each project and completed chats end it.
- Swipe a chat right for a circular pin button, or left for circular complete and delete buttons (no row separators). Chat rows mirror the desktop's **Settings → Appearance → Sidebar** layout, and long-pressing a row opens the same details shown on desktop hover (agents, model, device, branch or worktree count, folder, and PR links). Delete asks first and requires a live connection. A working chat cannot be completed.
- **Chat** virtualizes the transcript with `FlashList`, opens at the latest message without initial scroll jump, follows streaming output only while at the bottom, returns there when you send, and loads earlier turns without shifting the reading position. Replies render `openui-lang` fences with native Helios components, `mermaid` diagrams natively via SVG (flowcharts, sequence, state, class, and ER diagrams with source toggle and fullscreen view), desktop-parity Markdown (tables, task lists, images, clickable URLs, GitHub refs, SVGL file/app/agent icons, commands, and skills), user/reply/workspace image galleries via `/mobile/v1/artifacts/:hash` and `/mobile/v1/chats/:id/image` with fullscreen zoom, handoff banners, and SVGL agent logos with desktop agent/model names.
- **Composer** includes mode and computer pills above the bar, a tappable SVGL model icon before Send (opening fast swipe-down bottom sheets for mode, computer, and desktop's searchable model picker with agent account tabs and Helios reasoning effort slider), and `@mentions` / `/` command & skill pickers backed by `/mobile/v1/mentions`.
- Unsent messages in `outbox` appear immediately as normal bubbles with their state (`waiting`, `sending`, or `failed` with Retry) and **Edit** to withdraw back into the composer. Editing the first message of a chat the hub has not created yet returns everything typed there to **New chat**. Messages in `queued` show as waiting behind current work. Per-chat drafts persist when leaving a chat and clear on unpair.
- **Approvals** read Codex, ACP, plan and multi-question requests, show exact commands, and page through multiple questions one at a time. Live-only actions (`stop`, `answer`, `deleteChat`) show progress, prevent double taps, display errors next to the control, and stay disabled while offline.

The header menus and search use native iOS toolbars and do not appear on Android yet.
