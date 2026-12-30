# Releasing Helios

A release is a Git tag (`vX.Y.Z`) plus a GitHub Release with the macOS build attached. Its version must match `package.json`, `src-tauri/tauri.conf.json`, and `src-tauri/Cargo.toml`.

## Steps

1. Merge the release changes into `main`, then build from a clean checkout of that commit.
2. Build on an Apple Silicon Mac with the arm64 Node.js 24 setup from the [README](../../README.md#run-helios-locally):

   ```sh
   npm ci
   npm run tauri build -- --bundles app,dmg
   ```

3. Rename the DMG from `src-tauri/target/release/bundle/dmg/` to `Helios-macos-arm64.dmg`. Keep that name for every release so `releases/latest/download/Helios-macos-arm64.dmg` always points to the newest stable build.
4. Tag and publish:

   ```sh
   git tag vX.Y.Z && git push origin vX.Y.Z
   gh release create vX.Y.Z Helios-macos-arm64.dmg --generate-notes --prerelease
   ```

   Drop `--prerelease` for a stable release. `releases/latest` skips pre-releases.

## Signing

Local builds use ad hoc signing, so macOS blocks them on other computers. To open one anyway, try opening **Helios.app**, then choose **Open Anyway** in **System Settings → Privacy & Security**, or run `xattr -dr com.apple.quarantine /Applications/Helios.app`. Stable releases should use Developer ID signing and notarization. [Tauri macOS signing](https://v2.tauri.app/distribute/sign/macos/)

## Not yet in place

- No in-app updates. Users install new versions by downloading the DMG. The planned Tauri updater needs `latest.json` and an update signature attached to each release.
- No CI. Releases are built by hand on the maintainer's Mac.
