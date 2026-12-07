import { spawnSync } from "node:child_process"
import { tmpdir } from "node:os"
import type { TurnFileChange } from "../src/shared/runner.ts"

// --numstat parses the supplied patch without reading or writing the execution checkout.
export function codexTurnFiles(diff: string, savePatch?: (patch: Buffer) => NonNullable<TurnFileChange["patch"]>): TurnFileChange[] | undefined {
  if (!diff.trim()) return []
  const result = spawnSync("git", ["apply", "--numstat", "-z", "-"], {
    cwd: tmpdir(), input: diff, encoding: "utf8", timeout: 1_500, maxBuffer: 2 * 1024 * 1024,
  })
  if (result.status !== 0) return
  const files: TurnFileChange[] = []
  for (const entry of result.stdout.split("\0").filter(Boolean)) {
    const match = /^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(entry)
    if (!match) return
    const [, added, deleted, path] = match
    files.push(added === "-" || deleted === "-" ? { path } : { path, additions: Number(added), deletions: Number(deleted) })
  }
  const sections = diff.split(/(?=^diff --git )/m)
  if (savePatch && sections.length === files.length && sections.every(section => section.startsWith("diff --git "))) {
    for (const [index, file] of files.entries()) file.patch = savePatch(Buffer.from(sections[index]))
  }
  return files.length ? files : undefined
}
