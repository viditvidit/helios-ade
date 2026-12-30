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
| `app/` | Expo Router routes: the inbox, one status, a chat and a new chat |
| `src/inbox/` | Computer tabs, status tiles, Activity and Projects grouping, chat rows and their swipe actions |
| `src/chat/` | Transcript and composer |
| `src/hub/` | The only source of chat data and actions. A live hub client will replace the sample data behind the same exports |
| `src/ui/` | Theme values from the desktop's `theme.css`, icons and shared controls |

Import portable modules from the desktop through `@helios/shared/*`, which points at `../src/shared`. Use only modules without DOM, Tauri or desktop React dependencies.

## Behavior

- **Chats** filters by computer. The ⋯ menu groups by Activity or Projects, and the choice is saved on the phone.
- In Activity, each tile opens the chats with that status. Pinned and recent open chats are listed below. Completed chats stay behind their tile.
- In Projects, pinned chats lead each project and completed chats end it.
- Swipe a chat right to pin it, or left to complete or delete it. Delete asks first. A working chat cannot be completed.

The header menus and search use native iOS toolbars and do not appear on Android yet.
