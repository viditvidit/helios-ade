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

If the phone cannot reach the computer, allow incoming connections for Node in the macOS firewall, or run `npx expo start --tunnel`.

This is a standalone npm package with its own lockfile, so Expo's pinned React versions never affect the desktop or its releases. Add packages with `npx expo install`, and keep `react-dom` on the same version as `react`.

## Structure

| Location | Responsibility |
| --- | --- |
| `app/` | Expo Router routes: the inbox, one status, a chat and a new chat |
| `src/inbox/` | Computer tabs, status tiles, Activity and Projects grouping, chat rows and their swipe actions |
| `src/chat/` | Transcript and composer |
| `src/hub/` | The connection to the hub, saved chats and the outbox |
| `src/ui/` | Theme values from the desktop's `theme.css`, icons and shared controls |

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

- **Chats** filters by computer. The ⋯ menu groups by Activity or Projects, and the choice is saved on the phone.
- In Activity, each tile opens the chats with that status. Pinned and recent open chats are listed below. Completed chats stay behind their tile.
- In Projects, pinned chats lead each project and completed chats end it.
- Swipe a chat right to pin it, or left to complete or delete it. Delete asks first. A working chat cannot be completed.

The header menus and search use native iOS toolbars and do not appear on Android yet.
