import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"
import { readScriptFolder, refreshScriptFolders } from "./scriptDiscovery.ts"

const exec = promisify(execFile)
const helper = fileURLToPath(new URL("../../../hub/remoteWorkspace.mjs", import.meta.url))

test("discovers nested device scripts, keeps reads per checkout, and retries read errors", async () => {
  const directory = await mkdtemp(join(tmpdir(), "helios-script-discovery-"))
  try {
    await mkdir(join(directory, "reports app"))
    await writeFile(join(directory, "reports app/package.json"), JSON.stringify({ scripts: { dev: "vite" } }))
    await writeFile(join(directory, "reports app/pnpm-lock.yaml"), "")
    let deviceReads = 0
    let failManifest = false
    const device = {
      root: { computerId: "device-fixture", directory },
      access: {
        async invoke(command, args) {
          deviceReads++
          if (failManifest && command === "project_file") throw new Error("Device read failed")
          const payload = Buffer.from(JSON.stringify({ ...args, command })).toString("base64")
          const { stdout } = await exec(process.execPath, [helper, payload])
          const reply = JSON.parse(stdout)
          if (reply.error) throw new Error(reply.error)
          return reply.result
        },
      },
    }
    const local = {
      root: { computerId: "local", directory },
      access: { invoke: async command => command === "project_files"
        ? { entries: [{ name: "package.json", directory: false }] }
        : { text: JSON.stringify({ scripts: { test: "node --test" } }) } },
    }

    assert.equal((await readScriptFolder(local)).scripts[0].command, "npm run test")
    const first = await readScriptFolder(device)
    assert.deepEqual(first.scripts, [{ name: "dev", source: "reports app/package.json", command: "(cd './reports app' && pnpm run dev)" }])
    const initialReadCount = deviceReads
    assert.equal(await readScriptFolder(device), first)
    assert.equal(deviceReads, initialReadCount)

    failManifest = true
    refreshScriptFolders([device])
    assert.match((await readScriptFolder(device)).error, /Device read failed/)
    failManifest = false
    refreshScriptFolders([device])
    assert.deepEqual((await readScriptFolder(device)).scripts, first.scripts)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("reports a listener already present on the first scan after launch", async () => {
  const { watchNewPort } = await import("./projectScripts.ts")
  const port = await new Promise(resolve => {
    watchNewPort(async () => [3000, 3001], [3000], resolve)
  })
  assert.equal(port, 3001)
})
