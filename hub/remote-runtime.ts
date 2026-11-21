export const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'"

// Resolve before parsing the helper: an old system Node must not hide a usable nvm install.
export function remoteRuntime(node: string, minimum: number, args: string[]) {
  return `
for candidate in ${quote(node || 'node')} node "\${NVM_BIN:-/nonexistent}/node" "\${NVM_DIR:-$HOME/.nvm}"/versions/node/*/bin/node /usr/local/nvm/versions/node/*/bin/node "$HOME"/.nvm/versions/node/*/bin/node /usr/local/bin/node /usr/bin/node; do
  runtime=$(command -v "$candidate" 2>/dev/null) || continue
  major=$("$runtime" -p 'Number(process.versions.node.split(".")[0])' 2>/dev/null) || continue
  case "$major" in ''|*[!0-9]*) continue ;; esac
  if [ "$major" -ge ${minimum} ]; then
    PATH="$(dirname "$runtime"):$HOME/.local/bin:/usr/local/bin:$PATH"
    export PATH
    exec "$runtime" ${args.map(quote).join(' ')}
  fi
done
printf '%s\\n' 'SSH connected, but this operation needs Node ${minimum}+ on the remote computer. No compatible installation was found in PATH or nvm.' >&2
exit 1
`.trim()
}
