# Helios mobile

The Helios phone app, built with Expo. It pairs with the Helios hub on your computer and keeps working on a weak or missing connection.

## Run it

```sh
cd mobile
npm install
npm run ios
```

`npm run ios` builds and opens the native app on a simulator. Run `npm run typecheck` to check types.

### On your phone

1. Install Expo Go from the App Store and sign in.
2. On the computer, run `npx expo login` with the **same Expo account**. Expo Go refuses to open the project if the computer is signed out.
3. Run `npx expo start` in `mobile/`. Restart it if it was already running when you signed in.
4. With the phone on the same Wi-Fi, scan the QR code with the Camera app and allow local network access.

If Expo Go cannot load the app, allow incoming connections for Node in the macOS firewall, or run `npx expo start --tunnel`.

### Development build

Nearby discovery and Live Activities require a native build.

```sh
npx expo run:ios            # iPhone simulator, no Apple account needed
npx expo run:ios --device "iPhone Duo"
npx expo run:ios --device   # your iPhone
```

Each simulator needs its own install. **Shift+I** in the terminal only opens Helios where it is already installed. If several simulators share a name, pass the ID from `xcrun simctl list devices` instead.

For your iPhone, add your Apple account in Xcode's settings and turn on Developer Mode on the iPhone first. If `com.helios.mobile` is not available to your account, change `ios.bundleIdentifier` in `app.json`. Expo generates `ios/`, which stays out of Git. Run `npx expo prebuild --platform ios` after changing `app.json`, changing the Live Activity layout or adding a native package.

The Live Activities page opens without pairing. In the simulator, go straight to it with:

```sh
xcrun simctl openurl booted helios://live-activities
```

### Pair with Helios

In **Settings → Devices → Phones** on the computer, choose **Connect phone** on a trusted network. Scan the QR with the Camera app or inside Helios, then pick the number the phone shows on the computer. Or tap **Enter code**, select your Mac on the same Wi-Fi and type the eight digits beside the QR code. Nearby discovery requires a native build. For Tailscale or a network that blocks discovery, choose **Enter address** to type the address and port or paste the copied link. In Expo Go, **Enter code** opens the address field directly. A code pairs one phone within two minutes.

Expo’s tunnel only loads the app. The phone must reach the gateway separately. Open `http://IP:PORT/mobile/v1/inbox` on the phone using the displayed address. “Pair this phone in Helios” confirms reachability without using a code.

This is a standalone npm package with its own lockfile, so Expo's pinned React versions never affect the desktop or its releases. Add packages with `npx expo install`, and keep `react-dom` on the same version as `react`.

## Structure

| Location | Responsibility |
| --- | --- |
| `app/` | Expo Router routes: pairing, the inbox, one status, a chat, a new or side chat, changes, files, a scratchpad, usage, settings and the Live Activities page |
| `src/pairing/` | Welcome screen, QR scanner, nearby discovery, manual entry and `helios://pair` link handling |
| `src/inbox/` | Connection header line, computer tabs, status tiles, Activity and Projects grouping, memoized chat rows and swipe actions |
| `src/chat/` | Virtualized transcript, cached Markdown, native OpenUI renderer (`openui/`), `@mentions` menu and token rendering, model/mode/computer controls, attachments, approvals and questions, composer and per-chat drafts |
| `src/usage/` | What is left on each agent account: the composer ring and the list shared by the Usage screen and Chat options |
| `src/changes/` | The changed files and their diffs, highlighted by the desktop's `highlightCode` |
| `src/workbench/` | The panel a left swipe opens beside a chat, and the gesture that moves it |
| `src/live-activity/` | The Live Activity, its sync with running chats, and the page that triggers one with sample content |
| `src/hub/` | The connection to the hub, saved chats and the outbox |
| `src/ui/` | Theme values from the desktop's `theme.css`, SVGL agent logos, icons, reduced-motion hook, and shared controls such as `BottomSheet` and `SheetRow` |

`ContentBoundary` in `src/ui/error-boundary.tsx` shows a message as plain text when it cannot be drawn, and `RouteError` replaces a screen that fails. In an installed build, any other drawing error closes the app. Replies are parsed while they stream, so never nest repetition in a text pattern: an unclosed link once froze the app.

Import portable modules from the desktop through `@helios/shared/*`, which points at `../src/shared`. Use only modules without DOM, Tauri or desktop React dependencies.

## Connection

`src/hub/` talks to the hub's phone gateway through the contract in `src/shared/phone.ts`. Screens only use what `index.ts` exports.

| File | Responsibility |
| --- | --- |
| `session.ts` | One authenticated socket. It never reconnects itself |
| `connection.ts` | The only owner of reconnects. Retries wait longer each time, up to a minute, and start at once when the network returns or the app opens |
| `outbox.ts` | Messages, new chats, and pin, completed and read changes, saved until the hub confirms them |
| `inbox.ts` | The hub's chat list with unconfirmed changes shown on top |
| `usage.ts` | Usage readings for the paired computer, through the desktop's `HubUsage` |
| `transcripts.ts` | One chat's saved turns, loaded pages and live run, merged by turn ID |
| `storage.ts` | SQLite for saved chats and the outbox, and the system keychain for the pairing token |

- Saved chats open without a connection. A reconnect asks only for what changed since the last position.
- When the app reopens, it checks the old socket and opens a second one beside it if the answer is slow. The first to answer wins.
- A command keeps its ID across retries, so a lost reply never sends a message twice. Each chat delivers in order.
- Stop, answers to approvals, Edit and Retry of sent messages, and delete need a live connection and are never saved for later, because the request may have changed by then.

## Behavior

- **Pairing** opens when unpaired, offering a QR scanner, manual code entry and link pasting. A scanned code shows a number to pick on the computer, and **Cancel** stops waiting. Opening a `helios://pair` link starts immediately when unpaired and asks first when already paired. Every successful pairing opens Chats. When iOS asks for Local Network access during the first attempt, the app tries again once you answer. Pairing the same computer again keeps its chats, drafts and unsent messages. A different computer replaces them once it answers.
- **Chats** shows the Helios mark and name at the top left, virtualizes the inbox with `FlashList`, supports pull to refresh, and filters by computer. Use the ⋯ menu to change views, sort, fold groups or unpair with confirmation.
- When not live for more than about a second, a single quiet status line appears under the Helios header with tap-to-retry (or **Retry** when an app is too old). If the phone was removed on the computer, **Pair again** opens pairing over the saved chats. Saved chats stay readable offline.
- **Activity** lists Pinned, Needs Attention, Review and Working. Completed chats open from their tile. A pinned chat that needs attention or is completed stays under that status. **Projects** keeps pinned chats first and completed chats last within each project. Tap a tile to open its chats. Working includes idle open chats.
- Tap a group heading to fold or unfold its chats. Sort newest first, oldest first or by title. The ⋯ menu can collapse or expand all listed groups and turn on **Compact rows** for titles with trailing indicators. Project groups sort by latest activity or project name. The phone remembers the view, order, density and which groups you folded. Search shows matches even in folded groups and leaves their saved state alone.
- Swipe a chat right for a circular pin button, or left for circular complete and delete buttons (no row separators). Chat rows mirror the desktop's **Settings → Appearance → Sidebar** layout, and long-pressing a row opens the details shown on desktop hover (agents, model, device, branch or worktree count, folder, and PR links) in a bottom sheet. Delete asks first and requires a live connection. A working chat cannot be completed.
- **Chat** virtualizes the transcript with `FlashList`, opens at the latest message without initial scroll jump, follows streaming output only while at the bottom, returns there when you send, and loads earlier turns without shifting the reading position. The list, chat and workbench stay below the navigation bar during back swipes. Sent and queued prompts render Markdown with uncropped image thumbnails in a scrolling row. While the agent works, the collapsed view shows elapsed time, its latest progress message and one tool summary with the number of other tools. A finished reply shows what the agent wrote last. Messages it wrote between earlier steps stay in the collapsed work row with its thinking, except ones that hold a plan or `openui-lang`. The files changed card shows about seven files and scrolls for the rest. Replies render `openui-lang` fences with native Helios components, `mermaid` diagrams natively via SVG (flowcharts, sequence, state, class, and ER diagrams with source toggle and fullscreen view), desktop-parity Markdown (tables, task lists, images, clickable URLs, GitHub refs, SVGL file/app/agent icons, commands, and skills), user/reply/workspace image galleries via `/mobile/v1/artifacts/:hash` and `/mobile/v1/chats/:id/image` with fullscreen zoom, handoff banners, and SVGL agent logos with desktop agent/model names.
- **Composer** is one row while empty and unfocused. Focusing it, typing or attaching something expands it with a row beneath the text for the model and reasoning effort, mode, and computer. It grows to about six lines and then scrolls. Paste adds copied images as attachments, except in Expo Go. **+** opens Chat options, which holds the same selectors, photos, camera, files, `@mentions` and Review changes. `/` lists commands and skills. A picked command, skill or mention shows a short name in its own color, and the full reference is sent. `/side` opens a new side chat, from the menu or sent on its own. It is offered only in top-level chats.
- **Usage** shows what is left on each agent account. Open it from Settings or the composer. The screen lists every limit with its percentage and reset time. The resting composer shows a ring for the selected model, and **+ → Usage** opens the same details with that account first. Amber means 30% or less and red 15% or less, whatever thresholds the desktop uses. Readings older than a minute are checked when the phone connects, on pull to refresh in Chats, and when usage opens. An account is also checked when an open chat finishes a response. Pull down on the Usage screen to check everything. Readings stay in memory. Cursor sign-in for usage stays on the desktop.
- **Live Activity** shows running chats on the Lock Screen and in the Dynamic Island: working, waiting for an approval or answer, or several chats at once. **Settings → Live Activities** starts a real one with sample content. Tap a state to start or change it, **Play a full run** to step through a chat from start to finish, and **End Live Activity** to remove it. Expo Go can only draw a preview there. Tapping the activity opens the chat. Requests are answered there, because a Lock Screen button would also work on a locked phone.
- **Bottom sheets** are the app's only dialogs. They use `BottomSheet` and borderless `SheetRow`s, close by swiping down, tapping outside or when a link opens another screen, and have no dividers between sections. The model picker keeps search and account tabs above its list, and reasoning effort and Done below it.
- **Wide windows**, such as an open iPhone Duo or an iPad, show the chats in a sidebar beside the open chat. Like the desktop's, it starts with a button that hides it and **New chat**, and lists Pinned, Needs Attention, Review, Working and Completed as groups that fold. The phone remembers whether it is open. The workbench opens beside the chat and closes the sidebar when all three do not fit. If there is still no room, it covers the chat as on a phone. `src/ui/panes.ts` decides from the window size, never the device, so folding and rotating keep the open chat. The app supports landscape because iOS otherwise letterboxes it on the open display.
- **Workbench** follows a left swipe in a chat, including one from the strip an iPhone Duo keeps for the clock, or opens from the chat title or the ⋯ menu. It shows how many files changed with their line totals, then files, side chats, delegated agents, pull requests, scratchpads, and the chat's folder, branch and computer. Swipe right to return. Wide tables, code and diagrams keep their own sideways scrolling. Terminals and browser tabs stay on the desktop.
- **Changes** opens the current checkout from the workbench or the ⋯ menu. A reply’s files card opens the saved changes for that reply. Tap the heading for the list or a filename for just that file’s diff. This requires a hub with the reply changes route. Tap one to show its diff as the desktop's review does: highlighted code, line numbers that stay put, and a row for unmodified lines. Its header stays at the top while the diff scrolls. Tap a line to comment on it. New files show their text, except private files such as `.env`.
- **Delegated chats** open from their card or the workbench in the normal chat screen, with live output, approvals, Stop, follow-ups and their own workbench. Their computer is fixed. The card matches the desktop: a one-line request above the agent, model, effort and branch, with state, elapsed time and line totals at the right.
- **Side chats** open as full chats. **New side chat** starts from the parent's model, mode and computer. Pin, completion and delete stay on the parent.
- Unsent messages in `outbox` appear immediately as normal bubbles with their state (`waiting`, `sending`, or `failed` with Retry) and **Edit** to withdraw back into the composer. Editing the first message of a chat the hub has not created yet returns everything typed there to **New chat**. Messages in `queued` show as waiting behind current work. Per-chat drafts persist when leaving a chat and clear on unpair.
- **Approvals** read Codex, ACP, plan and multi-question requests, show exact commands, and page through multiple questions one at a time. Live-only actions (`stop`, `answer`, `deleteChat`) show progress, prevent double taps, display errors next to the control, and stay disabled while offline.

## Live Activities

| File | Responsibility |
| --- | --- |
| `state.ts` | What an activity can show, and the examples |
| `plugins/with-live-activity-layout.js` | Embeds the chat and example layouts in the iOS extension during prebuild |
| `widget.tsx` | The layout iOS draws. It runs outside the app, so its function cannot use other helpers or constants |
| `preview.tsx` | The same layout drawn in the app for the Live Activities page in Expo Go. Change both together |
| `live-activity.ts` | Starts, updates and ends the activity from the chat list |
| `chat-notifications.ts` | Shows local alerts for new requests and replies while the desktop is closed |
| `logos.ts` | The same agent logos `widget.tsx` holds, for the preview. Change both together |

ActivityKit sends the activity state to the extension. Expo normally reads its layout from the shared App Group. For a signing profile without that capability, the extension uses the copy bundled at prebuild. Regenerate the iOS project and rebuild after editing `widget.tsx` so this copy stays current.

Real and sample cards on the Lock Screen and in Notification Center use the appearance sent by the phone app. The Dynamic Island stays dark. An activity starts when a chat begins working while the app is open. It updates while the app runs and the hub is connected. iOS pauses the app soon after it leaves the screen, and updates stop until it returns. After two and a half minutes without one, the activity shows **Last update** with its age. When a desktop window connects, the phone clears chat notifications. Live Activities for running chats and pending requests continue with the desktop open. When work ends the activity closes. The app asks permission to show local notifications for new requests and replies while the desktop is closed. It waits for a fresh inbox on reconnect and skips old alerts. Phone updates require a running app connected to the hub. A suspended app cannot receive changes or dismiss alerts until it resumes. Rebuild the native app after adding the notifications module. Line counts and the text of a request appear only for a chat open on the phone.

The header menus and search use native iOS toolbars and do not appear on Android yet.
