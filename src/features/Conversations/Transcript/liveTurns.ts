import { createContext, startTransition, useContext, useLayoutEffect, useMemo, useReducer } from "react"
import type { DesktopState, Turn } from "@/features/Sessions"
import { turnFacts } from "@/shared/chatSummary"
import { editReceipt } from "@/shared/turnFileChanges"
import { latestProposedPlan } from "../Plans/PlanView"

export function replyIndex(turn: Turn) {
  return turn.parts.reduce((last, part, index) =>
    part.type === "text" && part.phase !== "reasoning" && part.text.trim() ? index : last, -1)
}

// Besides the transcript and live previews, parts drive Git links, inline plan
// decisions, unread replies and provider-reported edits in Changes and the dock.
function sameForDesktop(previous: Turn, next: Turn) {
  const fields = (turn: Turn) => {
    const { parts, ...metadata } = turn
    return JSON.stringify([metadata, turnFacts(turn), latestProposedPlan(parts)?.markdown, replyIndex(turn)])
  }
  const edits = (turn: Turn) => turn.parts.filter(part => editReceipt(turn, part))
  const before = edits(previous), after = edits(next)
  // Edits can hold whole files. Unchanged parts keep their identity, so only compare contents of replaced ones.
  return before.length === after.length &&
    after.every((part, index) => part === before[index] || JSON.stringify(part) === JSON.stringify(before[index])) &&
    fields(previous) === fields(next)
}

/** A stream belongs to the actual immutable turn in this desktop. Replacing
 * it with a settled turn, a different history or a new run drops the overlay. */
export function createLiveTurns() {
  const streams = new WeakMap<Turn, { latest: Turn }>()
  const listeners = new Set<() => void>()
  const current = (turn: Turn) => streams.get(turn)?.latest ?? turn
  const resolve = (turns: Turn[]) => turns.some(turn => current(turn) !== turn) ? turns.map(current) : turns
  return {
    current, resolve,
    publish(previous: Turn | undefined, next: Turn) {
      if (!previous || (next.runState !== "running" && next.runState !== "starting") ||
        previous.runState !== next.runState || !sameForDesktop(previous, next)) return false
      const stream = streams.get(previous) ?? { latest: previous }
      if (stream.latest !== next) {
        stream.latest = next
        streams.set(previous, stream)
        streams.set(next, stream)
        for (const listener of listeners) listener()
      }
      return true
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    snapshot(state: DesktopState): DesktopState {
      return { ...state, projects: state.projects.map(project => ({ ...project, sessions: project.sessions.map(chat => {
        const turns = resolve(chat.turns)
        return turns === chat.turns ? chat : { ...chat, turns }
      }) })) }
    },
  }
}

export const LiveTurns = createContext<ReturnType<typeof createLiveTurns> | undefined>(undefined)

const empty: Turn[] = []
export function useLiveTurns(turns: Turn[] = empty) {
  const store = useContext(LiveTurns)
  const [revision, refresh] = useReducer(value => value + 1, 0)
  const visible = useMemo(() => store?.resolve(turns) ?? turns, [store, turns, revision])
  useLayoutEffect(() => {
    if (!store || !turns.some(turn => turn.runState === "running" || turn.runState === "starting")) return
    // A synchronous external-store update would restart a concurrent history
    // render as blocking work. Catch up after a concurrent mount as well.
    const update = () => {
      if (visible.some(turn => store.current(turn) !== turn)) startTransition(refresh)
    }
    update()
    return store.subscribe(update)
  }, [store, turns, visible])
  return visible
}
