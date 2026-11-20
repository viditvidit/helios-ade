import { ArrowUp02Icon, ComputerTerminal01Icon, Folder01Icon, GitPullRequestIcon, StopIcon } from "@hugeicons/core-free-icons"
import { useLayoutEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { HeliosMark } from "@/components/helios-mark"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { WorkspaceBranch } from "@/components/workspace-branch"
import { InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ModelPicker } from "@/components/model-picker"
import { usePreferences } from "@/shared/preferences"
import type { Mode, WorkspaceRunner } from "@/shared/runner"
import { ConversationTimeline } from "./timeline"
import { projectName, SessionStatus, sessionStatus } from "@/features/sessions"
import type { Session } from "@/features/sessions"

type Props = {
  directory: string
  branch?: string
  session: Session
  runner?: WorkspaceRunner
  running: boolean
  updatingFiles: boolean
  changeCount: number
  recent: ReactNode
  edit: (update: Partial<Session>) => void
  send: (prompt: string) => Promise<void>
  stop: () => void
  reviewChanges: () => void
}

export function AssistantWorkspace({ directory, branch, session, runner, running, updatingFiles, changeCount, recent, edit, send, stop, reviewChanges }: Props) {
  const { preferences } = usePreferences()
  const scroller = useRef<HTMLDivElement>(null)
  const transcript = useRef<HTMLDivElement>(null)
  const following = useRef(true)
  const [atLatest, setAtLatest] = useState(true)
  const empty = session.turns.length === 0 && !session.importInfo
  const canSend = !!runner && !running && !updatingFiles && !!session.draft.trim()

  useLayoutEffect(() => {
    const scroll = scroller.current
    const content = transcript.current
    if (!scroll || !content) return
    following.current = true
    const follow = () => {
      if (following.current) scroll.scrollTop = scroll.scrollHeight
    }
    follow()
    const observer = new ResizeObserver(follow)
    observer.observe(content)
    observer.observe(scroll)
    return () => observer.disconnect()
  }, [empty])

  const identity = <header className="thread-heading">
    {empty && <HeliosMark cubesOnly size={88} />}
    <h1 title={empty ? undefined : session.title}>{empty ? "Start a session" : session.title}</h1>
    <div className="session-metadata">
      {empty
        ? <span title={directory}><Icon icon={Folder01Icon} size={15} />{projectName(directory)}</span>
        : <SessionStatus session={session} running={running} />}
      {branch && <WorkspaceBranch branch={branch} />}
      <span><Icon icon={ComputerTerminal01Icon} size={14} />Local</span>
    </div>
  </header>

  const composer = session.importInfo ? <p className="composer-meta">History only · Native continuation is unavailable.</p> : <div className="composer-position">
    <form aria-label="Prompt composer" onSubmit={(event) => {
      event.preventDefault()
      if (canSend) void send(session.draft)
    }}>
      <div className="chat-composer">
        <InputGroupTextarea rows={2} aria-label="Prompt"
          placeholder={empty ? "Describe a change, ask a question, or paste an issue…" : "Send a follow-up…"}
          className="composer-input" value={session.draft}
          onChange={(event) => edit({ draft: event.currentTarget.value })}
          onKeyDown={(event) => {
            const composing = event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229
            if (event.key !== "Enter" || event.shiftKey || event.altKey || composing) return
            const modified = event.metaKey || event.ctrlKey
            if (preferences.sendOn === "ctrlEnter" ? !modified : modified) return
            if (!canSend) return
            event.preventDefault()
            event.currentTarget.form?.requestSubmit()
          }} />
        <InputGroupAddon align="block-end" className="composer-toolbar" role="group" aria-label="Prompt controls">
          <Select value={session.mode} disabled={running} onValueChange={(mode) => edit({ mode: mode as Mode })}>
            <SelectTrigger size="sm" className="composer-select" aria-label="Agent mode"><SelectValue /></SelectTrigger>
            <SelectContent position="popper"><SelectGroup><SelectItem value="plan">Plan</SelectItem><SelectItem value="build">Build</SelectItem></SelectGroup></SelectContent>
          </Select>
          <ModelPicker inline models={runner?.models ?? []} model={session.modelId} disabled={running}
            label="Select model" choose={(modelId) => edit({ modelId })} />
          {running
            ? <InputGroupButton className="composer-action" size="icon-sm" variant="secondary" aria-label="Stop turn" title="Stop turn" onClick={stop}><Icon icon={StopIcon} /></InputGroupButton>
            : <InputGroupButton className="composer-action" size="icon-sm" variant="default" type="submit" disabled={!canSend}
                title={runner ? "Send prompt" : "Runner disconnected"} aria-label="Send prompt"><Icon icon={ArrowUp02Icon} /></InputGroupButton>}
        </InputGroupAddon>
      </div>
    </form>
    {!runner && <p className="composer-meta">Runner disconnected</p>}
  </div>

  if (empty) return <div className="session-start">
    <div className="session-start-content">
      {identity}
      {composer}
      {recent}
    </div>
  </div>

  const ready = sessionStatus(session, running).tone === "success"
  return <div className="assistant-thread">
    <div className="conversation-scroll" role="region" aria-label="Session conversation" tabIndex={0} ref={scroller} onScroll={(event) => {
      const scroll = event.currentTarget
      const nearBottom = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 72
      following.current = nearBottom
      setAtLatest(nearBottom)
    }}>
      <div className="conversation-content" ref={transcript}>
        {identity}
        <ConversationTimeline turns={session.turns} running={running} />
        {ready && changeCount > 0 && <div className="review-summary">
          <Icon icon={GitPullRequestIcon} />
          <div><strong>Changes ready to review</strong><p>{changeCount} {changeCount === 1 ? "file" : "files"} changed</p></div>
          <Button size="sm" variant="outline" onClick={reviewChanges}>View changes</Button>
        </div>}
      </div>
    </div>
    {!atLatest && <div className="latest-action">
      <Button size="xs" variant="outline" onClick={() => {
        following.current = true
        if (scroller.current) {
          scroller.current.scrollTop = scroller.current.scrollHeight
          scroller.current.focus({ preventScroll: true })
        }
      }}>Latest</Button>
    </div>}
    {composer}
  </div>
}
