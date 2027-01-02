// Stages the publishable npm package in npm/dist from the renderer build and the compiled hub.
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { hubServiceFiles } from "../hub/remotePackage.ts"

const root = fileURLToPath(new URL("../", import.meta.url))
const source = join(root, "npm")
const stage = join(source, "dist")
const web = join(root, "dist")
if (!existsSync(join(web, "index.html"))) throw new Error("Build the renderer first: npm run build")

rmSync(stage, { recursive: true, force: true })
for (const [path, content] of Object.entries(hubServiceFiles())) {
  if (path.startsWith("node_modules/")) continue // npm installs these as the dependencies below.
  const destination = join(stage, "runtime", path)
  mkdirSync(dirname(destination), { recursive: true })
  writeFileSync(destination, content)
}
cpSync(web, join(stage, "web"), { recursive: true, filter: path => !path.endsWith(".DS_Store") })
copyFileSync(join(root, "LICENSE"), join(stage, "LICENSE"))
copyFileSync(join(source, "README.md"), join(stage, "README.md"))
copyFileSync(join(source, "helios.js"), join(stage, "helios.js"))
chmodSync(join(stage, "helios.js"), 0o755)
const { name, ...manifest } = JSON.parse(readFileSync(join(source, "package.json"), "utf8"))
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
// Pinned to the versions this build was made with. The hub also reads them when it packages a device.
const dependencies = Object.fromEntries(["@cursor/sdk", "@tanstack/markdown", "diff", "zod"].map(dependency =>
  [dependency, JSON.parse(readFileSync(join(root, "node_modules", dependency, "package.json"), "utf8")).version]))
writeFileSync(join(stage, "package.json"), JSON.stringify({ name, version, ...manifest, dependencies }, null, 2) + "\n")
