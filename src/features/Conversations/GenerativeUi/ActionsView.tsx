import { useContext, useId, useState, useEffect } from "react"
import type { z } from "zod"
import { Button } from "@/components/ui/button"
import { sameProjectFolder } from "@/shared/hub"
import { ChatGitHubLinks } from "@/shared/githubLinks"
import type { GitHubRef, GitHubView } from "@/shared/github"
import { readScriptFolder, scriptLabel, type ScriptDiscovery, type ScriptFolder } from "@/features/Run"
import { sameFileRoot, useGitHubRead, useProjectRead } from "@/features/Workbench"
import { fileTarget, MessageFiles } from "../Transcript/MessageText"
import { replyFileChanges } from "../Transcript/TurnFiles"
import { gitHubRef } from "./GitHubItemView"
import { ReplyReview, ReplyWorkspace, useReplyTarget, useVisibleReply } from "./replyTargets"
import type { generativeUiSchemas as schemas } from "./schemas"

type Actions = z.infer<typeof schemas.actions.props>
type Action = Actions["items"][number]

function Control({ label, reason, click, title }: { label: string; reason?: string; click?: () => void; title?: string }) {
  const id = useId()
  return <div className="flex min-w-0 flex-col gap-1">
    <Button type="button" size="sm" variant="outline" className="h-auto min-h-7 max-w-full whitespace-normal wrap-anywhere focus-visible:ring-2 focus-visible:ring-ring"
      disabled={!click || !!reason} aria-describedby={reason ? id : undefined} title={reason ?? title} onClick={click}>{label}</Button>
    {reason && <span id={id} className="text-xs text-muted-foreground wrap-anywhere">{reason}</span>}
  </div>
}

export function ActionsView({ props }: { props: Actions }) {
  const { ref, seen } = useVisibleReply()
  return <div ref={ref} className="flex min-w-0 flex-wrap items-start gap-2">
    {Array.isArray(props.items) && props.items.map((item, index) => item && <ActionButton key={index} item={item} seen={seen} />)}
  </div>
}

function ActionButton({ item, seen }: { item: Action; seen: boolean }) {
  const { runId, root, project, chat, github, workspace, projectId, offline } = useReplyTarget()
  const review = useContext(ReplyReview)
  const files = useContext(MessageFiles)
  const open = useContext(ChatGitHubLinks)
  const target = typeof item.target === "string" ? item.target.trim() : ""
  const label = item.kind === "diff" ? "Review changes"
    : item.kind === "script" ? `Run ${target || "script"}`
    : `Open ${target || (item.kind === "pr" ? "pull request" : "file")}`
  const disabled = (reason: string) => <Control label={label} reason={reason} />
  if (!runId || !root || !project || offline) return disabled("Reply checkout unavailable")
  if (item.kind === "diff") {
    const first = review && replyFileChanges(review.segments).find(file =>
      sameFileRoot(root, chat?.runner?.previewRunRoot?.(chat.threadId, file.turnId)))
    return review && first ? <Control label={label} click={() => review.open({ turnId: first.turnId, path: first.path })} />
      : disabled("No recorded changes for this reply")
  }
  if (!target) return disabled("Missing target")
  if (!seen) return disabled("Checking availability…")
  if (item.kind === "pr") {
    const reference = gitHubRef(target)
    if (!reference || !("number" in reference)) return disabled("Invalid pull request")
    return github && open ? <PullButton label={label} github={github} reference={reference} click={() => open(reference, runId)} />
      : disabled("GitHub unavailable")
  }
  const access = project.accessFor(root)
  if (!access) return disabled("Checkout unavailable")
  if (item.kind === "file") {
    const file = fileTarget(target, root.directory)
    if (!file || file.directory || /[\x00-\x1f]/.test(target)) return disabled("Use a file in this checkout")
    return files ? <FileButton label={label} root={root} access={access} path={file.path} click={() => files.open(file.path, undefined, root)} />
      : disabled("File preview unavailable")
  }
  if (item.kind !== "script") return disabled("Unknown action")
  if (!chat?.scriptsAllowed || !access.fileEditing) return disabled("Scripts unavailable in this chat")
  if (!workspace || workspace.projectId !== projectId || !workspace.roots.some(entry => sameFileRoot(root, entry))) return disabled("Terminal unavailable for this checkout")
  return <ScriptButton label={label} root={root} access={access} target={target} />
}

function FileButton({ label, root, access, path, click }: ScriptFolder & { label: string; path: string; click: () => void }) {
  const { data, error } = useProjectRead<{ exact_match?: { directory: boolean } }>("project_files", root.directory, path, { exact: true }, undefined, access)
  return <Control label={label} click={click} reason={data?.exact_match?.directory === false ? undefined : error || data ? "File unavailable" : "Checking file…"} />
}

function PullButton({ label, github, reference, click }: {
  label: string; github: NonNullable<ReturnType<typeof useReplyTarget>["github"]>; reference: GitHubRef; click: () => void
}) {
  const { value, loading, error } = useGitHubRead<GitHubView>(github.read, { ...github.route, read: { kind: "item", ref: reference } })
  return <Control label={label} click={click} reason={loading ? "Checking pull request…" : error || value?.kind !== "pull" ? "Pull request unavailable" : undefined} />
}

function ScriptButton({ label, root, access, target }: ScriptFolder & { label: string; target: string }) {
  const workspace = useContext(ReplyWorkspace)!
  const [result, setResult] = useState<ScriptDiscovery>()
  const { computerId, directory } = root
  useEffect(() => {
    let current = true
    void readScriptFolder({ root: { computerId, directory }, access }).then(value => { if (current) setResult(value) })
    return () => { current = false }
  }, [computerId, directory, access])
  if (!result || !sameFileRoot(root, result.root)) return <Control label={label} reason="Reading scripts…" />
  const custom = workspace.custom?.filter(script => sameProjectFolder(script.folder, { hostId: computerId, directory }))
    .map(script => ({ ...script, source: "Custom script" })) ?? []
  const matches = [...custom, ...result.scripts].filter(script => scriptLabel(script) === target)
  if (matches.length !== 1) return <Control label={label} reason={matches.length ? "Multiple scripts have this name" : result.error ?? "Script not found"} />
  const script = matches[0]
  async function run() {
    // A Run menu refresh may have replaced the discovery result since this button appeared.
    const current = await readScriptFolder({ root, access })
    if (current !== result) return setResult(current)
    workspace.run(root, script)
  }
  return <Control label={`Run ${scriptLabel(script)}`} title={`${script.command} · ${script.source}`} click={run} />
}
