# Browser tools on macOS

Press **⌘T** to open a workbench tab. Enter a URL, then open **…** at the right of the browser toolbar. The tools act on the page in this tab. A forwarded preview keeps its computer and checkout.

## Inspect a responsive layout

1. Choose **Device toolbar → Show device toolbar**. Pick a preset or type a width and height. Press Enter or leave the field to apply. Escape cancels the edit.
2. Drag the lower-right handle or focus it and use the arrow keys. Lock the aspect ratio to resize both dimensions together. Rotate swaps width and height. **Responsive** follows the available pane.
3. Choose **Open Developer Tools** or press **⌥⌘I**. Use Web Inspector to inspect elements, CSS, scripts, network requests, storage and timing. Right-click a page element for **Inspect Element** where WebKit supports it.
4. At 100% page zoom, evaluate `[window.innerWidth, window.innerHeight]` in the console. The iPhone 12 Pro preset should report `[390, 844]` in portrait and `[844, 390]` after rotation. Undock the inspector if it takes up part of the page.

The toolbar percentage shows how much Helios scales the preview to fit the pane. Page zoom is separate and can change the layout. These presets use desktop WebKit with a resized viewport. They retain the desktop user agent, pixel ratio and input behavior.

The toolbar starts hidden. **Always show in new tabs** changes the default. The current tab keeps its own size, zoom and appearance while you switch between workbench tabs.

## Manual verification

Use a local development server and a public page with repeated text, links and light and dark styles. Keep a second tab open. Use disposable profiles and data for the clearing steps.

| Control | What to try | Expected result |
| --- | --- | --- |
| Developer Tools | Edit CSS, run `document.title`, open Network and reload. Repeat in the packaged app. | Changes and traffic belong to the selected page. Sign-in popups and the packaged Helios workspace stay outside the preview inspector. |
| Device toolbar | Type into the page, switch between a phone and desktop preset, rotate and resize the pane. Use **Pick element** near a corner. | Input survives resizing. The selected element matches the pointer. Menus and the floating composer remain clickable. |
| Zoom | Focus the page and use **⌘+**, **⌘−** or the menu to reach 125%. Switch tabs and return. Press **⌘0**. | The first tab retains 125% until reset. The second tab and workspace stay unchanged. |
| Find in page | Press **⌘F**, type a repeated word with different casing, then use Enter and Shift+Enter. Search for missing text. Press Escape. | WebKit selects and scrolls to matches, wraps and shows **No matches** for missing text. Navigation clears the search. Check ⌘F in chat and Changes too. |
| Hard reload | Change a cached asset on the local server. Press **⇧⌘R** with Network open. | WebKit revalidates from the origin. The profile stays signed in. **⌘R** remains ordinary refresh. |
| Appearance | Choose **Light** in one tab and **Follow Helios** in another. Toggle the app theme. Try **Dark** too. | Only the following tab tracks the app. Check `matchMedia("(prefers-color-scheme: dark)").matches` on sites with their own theme settings. |
| Take a screenshot | Copy and paste into an image editor, save a PNG and attach to an image-capable chat with an existing draft. Cancel a save. | The image contains only the visible viewport. The phone PNG is 390 × 844 in portrait. Attaching preserves existing text and files and waits for you to send. Cancelling creates no file. |
| History | Visit two public pages. Search by host or title, then choose a result. | The current tab reopens the page. Local previews and private tabs add no history. |
| Downloads | Download a small file, dismiss the notice, then choose **Downloads → Show in Finder**. | The list shows recent status and Finder reveals the saved file. The list is in memory for this app session. Private downloads appear only in their own tab. |
| Clear browsing data | In **Browser settings**, create two disposable profiles. Visit a public site in each. Check the profile name in the confirmation, cancel once, then clear history alone and site data separately. | Cancel preserves both profiles. Clearing history leaves cookies intact. Clearing site data can sign out all tabs of the selected profile. The other profile and saved site permissions stay intact. |
| Print and settings | Choose **Print** and cancel. Choose **Browser settings**. | The native print panel opens for the page. Settings opens directly to Browser. |

Repeat the viewport, picker, search and screenshot checks in a narrow pane, full view (**⇧⌘F**) and a detached chat window. With a connected computer, also open a [forwarded local server](../../features.md#preview-tunnels-for-cross-device-testing) and verify the original address and route survive a hard reload.

## Build and run

From the checkout root, use Node.js 24 matching the Mac architecture and the [desktop prerequisites](../../README.md#run-helios-locally). Install once with `npm ci`. Start development with `npm run tauri dev`. To check the packaged build, run `npm run tauri build -- --bundles app` and open `src-tauri/target/release/bundle/macos/Helios.app`. The two builds have separate hub state.

Find, zoom, print and screenshots require macOS 11 or later. Named profiles require macOS 14 or later. Direct inspector launch relies on private WebKit APIs and may be unavailable on some WebKit versions. Screenshot capture supports up to 16 megapixels. Chat attachments share the composer's model and file-size limits. Check images for sensitive content before attaching.
