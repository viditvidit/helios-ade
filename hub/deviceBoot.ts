import { readFileSync } from "node:fs"
import type { Store } from "./store.ts"

// A PID can be reused after reboot. Only a verified boot change proves that the old process is gone.
export function deviceBoot(store: Store) {
  if (process.env.HELIOS_DEVICE !== "1" || process.platform !== "linux") return
  let id: string
  try { id = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim() }
  catch { return }
  if (!id) return
  const previous = store.db.prepare("SELECT value FROM metadata WHERE key='device_boot'").get()
  return {
    changed: !!previous && previous.value !== id,
    // Advance only after every interrupted receipt is durable.
    record() { store.db.prepare("INSERT OR REPLACE INTO metadata VALUES ('device_boot',?)").run(id) },
  }
}
