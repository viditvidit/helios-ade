// Receives one move bundle over SSH stdin into the device's data folder. The device service checks and unpacks it.
import { createHash } from 'node:crypto'
import { mkdir, open, rename, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

const { coordinatorId, id, size, sha256 } = JSON.parse(Buffer.from(process.argv[1], 'base64').toString())
async function receive() {
  if (!/^[\w-]{1,120}$/.test(coordinatorId) || !/^move-[a-z0-9-]{8,64}$/.test(id) || !Number.isSafeInteger(size)) throw Error('Invalid move')
  const folder = join(homedir(), '.helios', 'devices', coordinatorId, 'data', 'moves')
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const temporary = join(folder, id + '.part')
  const file = await open(temporary, 'wx', 0o600)
  try {
    const digest = createHash('sha256')
    let received = 0
    try {
      for await (const chunk of process.stdin) {
        received += chunk.length
        if (received > size) break
        digest.update(chunk)
        await file.writeFile(chunk)
      }
    } finally { await file.close() }
    if (received !== size || digest.digest('hex') !== sha256) throw Error('The transfer was interrupted. The chat stayed on its original computer.')
    await rename(temporary, join(folder, id + '.bundle'))
  } finally { await rm(temporary, { force: true }) }
  return { size }
}
try { console.log(JSON.stringify({ result: await receive() })) }
catch (error) { console.log(JSON.stringify({ error: error.message })); process.exitCode = 1 }
