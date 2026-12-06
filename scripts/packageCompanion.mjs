// Writes the device release, with the Windows companion, to a folder that can be copied to a PC.
// Usage: npm run package:companion -- <output folder>
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { hubServiceFiles } from "../hub/remotePackage.ts"

const output = process.argv[2] && resolve(process.argv[2])
if (!output) throw new Error("Usage: npm run package:companion -- <output folder>")
// Only an empty folder or a previous release is overwritten, so a mistyped path cannot clear other files.
if (existsSync(output) && readdirSync(output).length && !existsSync(join(output, "release.json"))) throw new Error(`${output} is not empty and is not a Helios release`)

const files = hubServiceFiles()
for (const [path, content] of Object.entries(files)) {
  const destination = join(output, path)
  mkdirSync(dirname(destination), { recursive: true })
  writeFileSync(destination, content)
}
// The same release id the coordinator computes, so a companion reports its release like an SSH device does.
writeFileSync(join(output, "release.json"), JSON.stringify({ release: createHash("sha256").update(JSON.stringify(files)).digest("hex") }, null, 2))
console.log(`Wrote the Helios device release to ${output}`)
console.log(`On the Windows PC, with Node 22.13 or later: node hub\\companion.mjs install`)
