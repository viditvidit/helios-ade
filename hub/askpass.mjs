// ssh runs this for each prompt. It relays the question to the hub and prints the user's answer.
import { connect } from 'node:net'

const socket = connect(process.env.HELIOS_ASKPASS_SOCKET)
let reply = ''
socket.on('error', () => process.exit(1))
socket.on('data', chunk => { reply += chunk })
socket.on('end', () => {
  if (!reply) process.exit(1)
  process.stdout.write(JSON.parse(reply) + '\n')
})
socket.write(JSON.stringify(process.argv[2] ?? '') + '\n')
