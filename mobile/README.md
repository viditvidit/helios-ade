# Helios mobile

The Helios phone app, built with Expo. It currently runs on **sample data**: nothing connects to a hub, and changes reset when the app restarts.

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

If the phone cannot reach the computer, allow incoming connections for Node in the macOS firewall, or run `npx expo start --tunnel`.

This is a standalone npm package with its own lockfile, so Expo's pinned React versions never affect the desktop or its releases. Add packages with `npx expo install`, and keep `react-dom` on the same version as `react`.

## Structure

| Location | Responsibility |
| --- | --- |
| `app/` | Expo Router routes: pairing, the inbox, one status, a chat and a new chat |
| `src/pairing/` | Welcome screen, QR scanner, paste-a-link entry and `helios://pair` link handling |
| `src/inbox/` | Connection header line, computer tabs, status tiles, Activity and Projects grouping, memoized chat rows and swipe actions |
| `src/chat/` | Virtualized transcript, cached Markdown, approvals and questions, composer and per-chat drafts |
| `src/hub/` | The only source of chat data and actions. A live hub client will replace the sample data behind the same exports |
| `src/ui/` | Theme values from the desktop's `theme.css`, icons, reduced-motion hook and shared controls |

Import portable modules from the desktop through `@helios/shared/*`, which points at `../src/shared`. Use only modules without DOM, Tauri or desktop React dependencies.

## Behavior

- **Pairing** opens when unpaired, offering a QR scanner with paste-a-link as the fallback. Opening a `helios://pair` link pairs immediately when unpaired and asks before replacing an existing computer.
- **Chats** virtualizes the inbox with `FlashList`, supports pull to refresh, and filters by computer. The ⋯ menu switches between Activity and Projects (saved on the phone) and holds **Unpair** with confirmation.
- When not live for more than about a second, a single quiet status line appears under the **Chats** title with tap-to-retry (or **Pair again** / **Retry** when blocked). Saved chats stay readable offline.
- In Activity, each tile opens the chats with that status. Pinned and recent open chats are listed below; completed chats stay behind their tile. In Projects, pinned chats lead each project and completed chats end it.
- Swipe a chat right to pin it, or left to complete or delete it. Delete asks first and requires a live connection. A working chat cannot be completed.
- **Chat** virtualizes the transcript with `FlashList`, opens at the latest message, follows streaming output only while at the bottom, and loads earlier turns without shifting the reading position.
- Unsent messages in `outbox` appear immediately as normal bubbles with their state (`waiting`, `sending`, or `failed` with Retry) and **Edit** to withdraw back into the composer. Messages in `queued` show as waiting behind current work. Per-chat drafts persist when leaving a chat and clear on unpair.
- **Approvals** read Codex, ACP, plan and multi-question requests, show exact commands, and page through multiple questions one at a time. Live-only actions (`stop`, `answer`, `deleteChat`) show progress, prevent double taps, display errors next to the control, and stay disabled while offline.

The header menus and search use native iOS toolbars and do not appear on Android yet.
