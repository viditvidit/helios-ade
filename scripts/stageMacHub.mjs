import { createHash } from "node:crypto"
import { launcher, serviceName } from "../hub/hubAgent.ts"
import { execFileSync } from "node:child_process"
import { copyFileSync, cpSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync, chmodSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { hubServiceFiles } from "../hub/remotePackage.ts"

if (process.platform === "darwin") {
  if (process.versions.node.split(".")[0] !== "24") throw new Error("Build the macOS bundle with Node.js 24")
  const architecture = { aarch64: "arm64", x86_64: "x64" }[process.env.TAURI_ENV_ARCH]
  if (architecture && architecture !== process.arch) throw new Error("Build with a Node executable matching the app architecture")
  const runtime = realpathSync(process.execPath)
  const root = fileURLToPath(new URL("../", import.meta.url))
  const stage = join(root, "src-tauri", "target", "helios-hub")
  const license = readFileSync(join(dirname(runtime), "..", "LICENSE"))
  const files = hubServiceFiles()
  const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
  files["package.json"] = JSON.stringify({ type: "module", version })
  rmSync(stage, { recursive: true, force: true })
  mkdirSync(join(stage, "service"), { recursive: true })
  const node = join(stage, serviceName)
  copyFileSync(runtime, node)
  chmodSync(node, 0o755)
  const identity = process.env.APPLE_SIGNING_IDENTITY || "-"
  execFileSync("/usr/bin/codesign", ["--force", "--sign", identity,
    ...(identity === "-" ? ["--timestamp=none"] : ["--timestamp", "--options", "runtime",
      "--entitlements", join(root, "scripts/node-entitlements.plist")]), node], { stdio: "inherit" })
  const dist = join(root, "dist")
  const hash = createHash("sha256").update(JSON.stringify(files))
  for (const file of readdirSync(dist, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile())
    .map(entry => join(entry.parentPath, entry.name)).sort()) {
    hash.update(file.slice(dist.length)).update(readFileSync(file))
  }
  cpSync(dist, join(stage, "service", "dist"), { recursive: true })
  const release = hash.digest("hex")
  writeFileSync(join(stage, "service", "RELEASE"), release)
  writeFileSync(join(stage, "helios"), launcher, { mode: 0o755 })
  writeFileSync(join(stage, "service", "NODE-LICENSE.txt"), license)
  for (const [path, content] of Object.entries(files)) {
    const destination = join(stage, "service", path)
    mkdirSync(dirname(destination), { recursive: true })
    writeFileSync(destination, content)
  }
}
