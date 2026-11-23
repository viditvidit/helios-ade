import { execFileSync } from "node:child_process"
import { copyFileSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync, chmodSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { remoteFiles } from "../hub/remotePackage.ts"

if (process.platform === "darwin") {
  if (process.versions.node.split(".")[0] !== "24") throw new Error("Build the macOS bundle with Node.js 24")
  const architecture = { aarch64: "arm64", x86_64: "x64" }[process.env.TAURI_ENV_ARCH]
  if (architecture && architecture !== process.arch) throw new Error("Build with a Node executable matching the app architecture")
  const runtime = realpathSync(process.execPath)
  const root = fileURLToPath(new URL("../", import.meta.url))
  const stage = join(root, "src-tauri", "target", "helios-hub")
  const license = readFileSync(join(dirname(runtime), "..", "LICENSE"))
  const paths = ["hub", "src/shared"].flatMap(folder => readdirSync(join(root, folder)).sort()
    .filter(name => /\.(ts|js|mjs|py)$/.test(name)).map(name => `${folder}/${name}`))
  const files = { "package.json": '{"type":"module"}', ...remoteFiles(paths) }
  rmSync(stage, { recursive: true, force: true })
  mkdirSync(join(stage, "service"), { recursive: true })
  const node = join(stage, "helios-node")
  copyFileSync(runtime, node)
  chmodSync(node, 0o755)
  const identity = process.env.APPLE_SIGNING_IDENTITY || "-"
  execFileSync("/usr/bin/codesign", ["--force", "--sign", identity,
    ...(identity === "-" ? ["--timestamp=none"] : ["--timestamp", "--options", "runtime",
      "--entitlements", join(root, "scripts/node-entitlements.plist")]), node], { stdio: "inherit" })
  writeFileSync(join(stage, "service", "NODE-LICENSE.txt"), license)
  for (const [path, content] of Object.entries(files)) {
    const destination = join(stage, "service", path)
    mkdirSync(dirname(destination), { recursive: true })
    writeFileSync(destination, content)
  }
}
