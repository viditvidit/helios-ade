/** Parse connection details only; never execute pasted shell text. */
export function parseSshAddress(input: string, defaultPort: string) {
  let target = input.trim(), port = defaultPort
  if (target.startsWith('ssh://')) {
    const uri = new URL(target)
    if (uri.password || uri.search || uri.hash || (uri.pathname && uri.pathname !== '/')) throw new Error('Use an SSH URI containing only a user, host and port.')
    target = `${uri.username ? `${uri.username}@` : ''}${uri.hostname}`
    port = uri.port || defaultPort
  } else if (/^ssh\s/.test(target)) {
    const words = target.split(/\s+/).slice(1)
    let destination = '', user = ''
    for (let i = 0; i < words.length; i++) {
      const word = words[i]
      if (word === '-p' || word === '-l') {
        const value = words[++i]
        if (!value) throw new Error(`Missing value for ${word}.`)
        if (word === '-p') port = value
        else user = value
      } else if (/^-p\d+$/.test(word)) port = word.slice(2)
      else if (word.startsWith('-') || destination) throw new Error('Paste ssh [-p port] [-l user] host. Put other SSH options in your SSH config and use its alias.')
      else destination = word
    }
    if (user && destination.includes('@')) throw new Error('Specify the SSH user once, using user@host or -l user.')
    target = user ? `${user}@${destination}` : destination
  }
  if (!/^[a-zA-Z0-9_][a-zA-Z0-9_.@-]{0,200}$/.test(target)) throw new Error('Enter an SSH alias, user@host, SSH URI or ssh command.')
  // Without a port, the SSH configuration decides.
  if (!port.trim()) return { target, sshPort: undefined }
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) throw new Error('SSH port must be between 1 and 65535.')
  return { target, sshPort: Number(port) }
}
