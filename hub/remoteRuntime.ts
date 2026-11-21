export const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'"

// Prefer the device’s configured/default Node. Check capabilities, not the hub’s version.
export function remoteRuntime(node: string, args: string[]) {
  return `
for candidate in ${quote(node || 'node')} node "\${NVM_BIN:-/nonexistent}/node" "\${NVM_DIR:-$HOME/.nvm}"/versions/node/*/bin/node /usr/local/nvm/versions/node/*/bin/node "$HOME"/.nvm/versions/node/*/bin/node /usr/local/bin/node /usr/bin/node; do
  runtime=$(command -v "$candidate" 2>/dev/null) || continue
  if "$runtime" -e 'process.exit(typeof fetch === "function" && typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? 0 : 1)' 2>/dev/null; then
    PATH="$(dirname "$runtime"):$HOME/.local/bin:/usr/local/bin:$PATH"
    export PATH
    exec "$runtime" ${args.map(quote).join(' ')}
  fi
done
printf '%s\\n' 'SSH connected, but no usable Node was found. Helios needs fetch and AbortSignal.timeout from the device’s Node; it does not need to match the hub version.' >&2
exit 1
`.trim()
}
