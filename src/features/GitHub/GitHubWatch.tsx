import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { gitHubWatchEvents, type GitHubScope, type GitHubTarget, type GitHubWatchEvent, type GitHubWatchRequest, type GitHubWatchView } from "@/shared/github"
import type { WorkspaceRunner } from "@/shared/runner"
import { GitHubErrorMessage, GitHubText } from "./GitHubControls"

export type GitHubWatchControl = { chatId: string; chatTitle: string; gateway: NonNullable<WorkspaceRunner["githubWatch"]>; computerName: (id: string) => string }
const eventNames: Record<GitHubWatchEvent, string> = { checks: "Check results", reviews: "Reviews", comments: "Comments", conflicts: "Merge conflicts", closure: "Closed or merged" }

export function GitHubWatch({ control, target, scope, repo, number, open, link, showForm = false }: {
  control: GitHubWatchControl; target: GitHubTarget; scope?: GitHubScope; repo: string; number: number; open: boolean; link?: () => void; showForm?: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const [view, setView] = useState<GitHubWatchView>()
  const [prompt, setPrompt] = useState("")
  const [events, setEvents] = useState<GitHubWatchEvent[]>(["checks"])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const { gateway, chatId } = control
  const { hostId, projectId, directory } = target
  const watching = Boolean(view?.watch)
  useEffect(() => {
    const controller = new AbortController()
    const request: GitHubWatchRequest = { kind: "status", target: { projectId, hostId, directory, threadId: chatId }, repo, number }
    async function refresh() {
      try {
        const next = await gateway(request, controller.signal)
        if (!controller.signal.aborted) setView(next)
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause))
      }
    }
    void refresh()
    const timer = watching && !busy ? window.setInterval(refresh, 12_000) : undefined
    return () => { controller.abort(); window.clearInterval(timer) }
  }, [gateway, chatId, hostId, projectId, directory, repo, number, watching, busy])

  async function change(kind: "start" | "stop") {
    if (!view?.route || busy || kind === "start" && !scope) return
    setBusy(true); setError("")
    const params = { target: { ...target, threadId: chatId }, repo, number }
    try {
      const next = await gateway(kind === "start" && scope ? { ...params, kind, scope, events, prompt, route: view.route } : { ...params, kind: "stop" })
      setView(next)
      if (kind === "start") link?.()
      else setExpanded(false)
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  if (!open && !watching && !showForm) return null
  const route = view?.route
  const valid = route?.hostId === hostId
  return <section className="space-y-2" aria-label="Pull request watch">
    {!showForm && <div className="flex flex-wrap items-center gap-2">
      <Button size="xs" variant="outline" className="border-border/30" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{watching ? "Watching PR" : "Watch PR"}</Button>
      {view?.watch && <span role="status" className="text-xs text-muted-foreground">{view.watch.status}</span>}
    </div>}
    <GitHubErrorMessage>{error}</GitHubErrorMessage>
    {showForm && !open && !watching ? <p className="text-sm text-muted-foreground">{view ? "This pull request is closed." : "Checking watch status…"}</p> : (expanded || showForm) && <form className="space-y-3 rounded-md border border-border/30 p-3" onSubmit={event => { event.preventDefault(); if (!watching) void change("start") }}>
      <p className="wrap-anywhere text-sm">Run in <strong>{control.chatTitle}</strong> when GitHub reports an update. The hub must be running.</p>
      {route && <p className="wrap-anywhere text-xs text-muted-foreground">{control.computerName(route.hostId)} · {route.directory} · {route.modelId.split("/").at(-1)} · {route.permission}</p>}
      {view?.watch ? <>
        <p className="text-xs text-muted-foreground">{view.watch.events.map(event => eventNames[event]).join(" · ")}</p>
        <GitHubText label="Prompt" readOnly value={view.watch.prompt} />
        <Button type="button" size="xs" variant="outline" className="border-border/30" disabled={busy} onClick={() => void change("stop")}>Stop watching</Button>
      </> : <>
        {(!route || !valid) && <p className="text-xs text-muted-foreground">Send a turn in this chat on the selected checkout to save its execution route.</p>}
        <fieldset className="flex flex-wrap gap-3" disabled={busy}><legend className="mb-2 text-xs font-medium">Events</legend>
          {gitHubWatchEvents.map(event => <label key={event} className="flex items-center gap-1 text-xs">
            <input type="checkbox" checked={events.includes(event)} onChange={change => setEvents(current => change.target.checked ? [...current, event] : current.filter(value => value !== event))} />{eventNames[event]}
          </label>)}
        </fieldset>
        <GitHubText label="Prompt" value={prompt} maxLength={8_000} onChange={event => setPrompt(event.target.value)} />
        <Button type="submit" size="xs" disabled={busy || !scope || !valid || !prompt.trim() || !events.length}>{busy ? "Starting…" : "Start watching"}</Button>
      </>}
    </form>}
  </section>
}
