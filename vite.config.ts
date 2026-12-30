import { fork } from "node:child_process"
import { randomBytes } from "node:crypto"
import { rename, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { seedDevHub } from "./scripts/seedDevHub.ts"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, loadEnv } from "vite"
import type { Plugin } from "vite"
import { viteStaticCopy } from "vite-plugin-static-copy"

function tauriDevHub(): Plugin {
  let stop: (() => Promise<void>) | undefined
  const token = randomBytes(32).toString("hex")
  return {
    name: "helios-dev-hub",
    async configureServer(server) {
      // Separate from the packaged app's ~/.helios/hub so both can run at once.
      const directory = join(homedir(), ".helios", "hub-dev")
      await seedDevHub(join(homedir(), ".helios", "hub"), directory)
      const { HELIOS_DEV_HUB_NODE } = loadEnv(server.config.mode, server.config.envDir, "HELIOS_DEV_HUB_NODE")
      const child = fork(fileURLToPath(new URL("./hub/server.ts", import.meta.url)), ["--data-dir", directory], {
        execPath: HELIOS_DEV_HUB_NODE || process.execPath,
        env: { ...process.env, HELIOS_HUB_TOKEN: token, HELIOS_HUB_PORT: "1421" },
        stdio: ["ignore", "inherit", "inherit", "ipc"],
      })
      const closed = new Promise<void>(resolve => child.once("close", () => resolve()))
      stop = async () => {
        if (child.connected) child.disconnect()
        await closed
      }
      await new Promise<void>((resolve, reject) => {
        child.once("message", () => resolve())
        child.once("error", reject)
        child.once("exit", () => reject(new Error("Helios hub failed to start. Check the hub output above and stop any manually running hub before retrying.")))
      })
      // Vite blocks .env.* files. The desktop receives this token through native IPC.
      const tokenFile = join(directory, ".env.helios-dev")
      const temporary = `${tokenFile}.${child.pid}`
      try {
        await writeFile(temporary, token, { mode: 0o600, flag: "wx" })
        await rename(temporary, tokenFile)
      } catch (error) {
        await stop()
        throw error
      }
    },
    async closeBundle() { await stop?.() },
  }
}

export default defineConfig(({ command, mode, isPreview }) => ({
  plugins: [
    react(), tailwindcss(),
    viteStaticCopy({
      targets: ["cmaps", "standard_fonts", "iccs", "wasm"].map(directory => ({
        src: `node_modules/pdfjs-dist/${directory}/*`,
        dest: `pdfjs/${directory}`,
        rename: { stripBase: true },
      })),
    }),
    command === "serve" && mode === "tauri" && !isPreview && tauriDevHub(),
  ],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // The desktop font policy requires local files, even for the small math delimiter font.
  build: { assetsInlineLimit: path => path.endsWith(".woff2") ? false : undefined },
  // Pre-bundle lazy viewer deps so opening a 3D or PDF file in dev never triggers a full page reload.
  optimizeDeps: {
    include: [
      "three",
      "three/addons/controls/OrbitControls.js",
      "three/addons/libs/fflate.module.js",
      "three/addons/loaders/GLTFLoader.js",
    ],
  },
  clearScreen: false,
  server: {
    host: "127.0.0.1",
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
}))
