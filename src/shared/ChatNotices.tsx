import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"

/** A message about the chat or its connection that is not a request for a decision. */
export type ChatNotice = {
  id: string
  tone: "error" | "warning" | "info"
  text: string
  busy?: boolean
  /** One follow-up the notice offers, such as reconciling an uncertain run. */
  action?: { label: string; disabled?: boolean; run: () => void | Promise<void> }
  dismissLabel?: string
  dismiss?: () => void
}

type PopoverOpening = "automatic" | "manual" | undefined
type Notices = {
  notices: ChatNotice[]
  publish: (source: string, notices: ChatNotice[]) => void
  opening: PopoverOpening
  setOpening: (opening: PopoverOpening) => void
}
const NoticesContext = createContext<Notices | undefined>(undefined)

/** Collects notices from anywhere in the workspace so the title bar can list them instead of the composer. */
export function ChatNoticesProvider({ children }: { children: ReactNode }) {
  const [sources, setSources] = useState<Record<string, ChatNotice[]>>({})
  const [opening, setOpening] = useState<PopoverOpening>()
  const publish = useCallback((source: string, notices: ChatNotice[]) => setSources(current => {
    const { [source]: _removed, ...rest } = current
    return notices.length ? { ...rest, [source]: notices } : rest
  }), [])
  // Several panes can report the same notice, such as a lost hub connection.
  const notices = useMemo(() => [...new Map(Object.values(sources).flat().map(notice => [notice.id, notice])).values()], [sources])
  const previousAlerts = useRef(new Map<string, string>())
  useEffect(() => {
    // Action updates, such as disabling Reconcile while it runs, do not reopen the popover.
    const alerts = new Map(notices.filter(notice => notice.tone !== "info").map(notice => [notice.id, notice.text]))
    if (!notices.length) setOpening(undefined)
    else if ([...alerts].some(([id, text]) => previousAlerts.current.get(id) !== text)) {
      setOpening(current => current ?? "automatic")
    }
    previousAlerts.current = alerts
  }, [notices])
  const value = useMemo<Notices>(() => ({ notices, publish, opening, setOpening }), [notices, publish, opening])
  return <NoticesContext.Provider value={value}>{children}</NoticesContext.Provider>
}

export function useChatNotices() { return useContext(NoticesContext) }

/** Reports a component's current notices under `source`, and withdraws them when it unmounts. */
export function usePublishNotices(source: string, notices: ChatNotice[]) {
  const publish = useContext(NoticesContext)?.publish
  const latest = useRef(notices)
  latest.current = notices
  const key = JSON.stringify(notices.map(({ id, tone, text, busy, action, dismiss, dismissLabel }) => [id, tone, text, busy, action?.label, action?.disabled, !!dismiss, dismissLabel]))
  useEffect(() => {
    publish?.(source, latest.current.map(notice => ({
      ...notice,
      action: notice.action && { ...notice.action, run: () => latest.current.find(item => item.id === notice.id)?.action?.run() },
      dismiss: notice.dismiss && (() => latest.current.find(item => item.id === notice.id)?.dismiss?.()),
    })))
  }, [publish, source, key])
  useEffect(() => () => publish?.(source, []), [publish, source])
}
