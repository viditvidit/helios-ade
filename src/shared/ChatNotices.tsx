import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"

/** A message about the chat or its connection that is not a request for a decision. */
export type ChatNotice = {
  id: string
  tone: "error" | "info"
  text: string
  /** One follow-up the notice offers, such as reconciling an uncertain run. */
  action?: { label: string; disabled?: boolean; run: () => void | Promise<void> }
  dismiss?: () => void
}

type Notices = { notices: ChatNotice[]; publish: (source: string, notices: ChatNotice[]) => void }
const NoticesContext = createContext<Notices | undefined>(undefined)

/** Collects notices from anywhere in the workspace so the title bar can list them instead of the composer. */
export function ChatNoticesProvider({ children }: { children: ReactNode }) {
  const [sources, setSources] = useState<Record<string, ChatNotice[]>>({})
  const publish = useCallback((source: string, notices: ChatNotice[]) => setSources(current => {
    const { [source]: _removed, ...rest } = current
    return notices.length ? { ...rest, [source]: notices } : rest
  }), [])
  // Several panes can report the same notice, such as a lost hub connection.
  const value = useMemo<Notices>(() => ({ notices: [...new Map(Object.values(sources).flat().map(notice => [notice.id, notice])).values()], publish }), [sources, publish])
  return <NoticesContext.Provider value={value}>{children}</NoticesContext.Provider>
}

export function useChatNotices() { return useContext(NoticesContext)?.notices ?? [] }

/** Reports a component's current notices under `source`, and withdraws them when it unmounts. */
export function usePublishNotices(source: string, notices: ChatNotice[]) {
  const publish = useContext(NoticesContext)?.publish
  const latest = useRef(notices)
  latest.current = notices
  const key = JSON.stringify(notices.map(({ id, tone, text, action, dismiss }) => [id, tone, text, action?.label, action?.disabled, !!dismiss]))
  useEffect(() => {
    publish?.(source, latest.current.map(notice => ({
      ...notice,
      action: notice.action && { ...notice.action, run: () => latest.current.find(item => item.id === notice.id)?.action?.run() },
      dismiss: notice.dismiss && (() => latest.current.find(item => item.id === notice.id)?.dismiss?.()),
    })))
  }, [publish, source, key])
  useEffect(() => () => publish?.(source, []), [publish, source])
}
