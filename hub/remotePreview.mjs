// Executed by the device's Node over the preview SSH connection.
import { connect, createServer } from "node:net"
import { unlinkSync } from "node:fs"
import { setTimeout as delay } from "node:timers/promises"

const [source, port, receiverPort, socketPath, automatic] = process.argv.slice(1)
process.stdin.resume()
process.stdin.on("end", () => process.exit(0))

if (source === "local") {
  process.on("exit", () => { try { unlinkSync(socketPath) } catch {} })
  const server = createServer(client => {
    const upstream = connect(socketPath)
    client.on("error", () => upstream.destroy()).on("close", () => upstream.destroy())
    upstream.on("error", () => client.destroy()).on("close", () => client.destroy())
    client.pipe(upstream).pipe(client)
  })
  server.once("listening", () => console.log(`helios-preview-ready ${server.address().port}`))
  if (automatic === "true") {
    server.once("error", error => {
      if (error.code !== "EADDRINUSE") throw error
      server.listen(0, "127.0.0.1")
    })
  }
  server.listen(Number(receiverPort), "127.0.0.1")
} else {
  while (true) {
    const ready = await new Promise(resolve => {
      const socket = connect(Number(port), "127.0.0.1")
      const finish = ok => { socket.destroy(); resolve(ok) }
      socket.once("connect", () => finish(true)).once("error", () => finish(false))
      socket.setTimeout(1000, () => finish(false))
    })
    if (ready) break
    await delay(2000)
  }
  console.log("helios-preview-ready")
}
