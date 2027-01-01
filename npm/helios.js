#!/usr/bin/env node
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

if (Number(process.versions.node.split(".")[0]) < 24) {
  console.error(`Helios needs Node.js 24 or newer. This is ${process.version}.`)
  process.exit(1)
}
// Loaded after the check, because the hub uses features older versions cannot parse or import.
const { main } = await import("./runtime/hub/webLauncher.js")
const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"))
await main(process.argv.slice(2), { version, web: fileURLToPath(new URL("./web", import.meta.url)) })
