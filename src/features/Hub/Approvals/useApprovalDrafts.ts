import { useEffect, useState } from "react"
import type { Approval } from "@/shared/runtime"

export type QuestionDraft = { choices: number[]; text: string }
export type ApprovalDraft = {
  questionIndex?: number
  questions?: Record<number, QuestionDraft>
  error?: string
}

export function useApprovalDrafts(approvals: readonly Approval[]) {
  const [drafts, setDrafts] = useState(() => new Map<string, ApprovalDraft>())

  useEffect(() => {
    const pendingIds = new Set(approvals.map(approval => approval.id))
    setDrafts(current => {
      if ([...current.keys()].every(id => pendingIds.has(id))) return current
      return new Map([...current].filter(([id]) => pendingIds.has(id)))
    })
  }, [approvals])

  function update(id: string, changes: Partial<ApprovalDraft>) {
    setDrafts(current => new Map(current).set(id, { ...current.get(id), ...changes }))
  }

  return { drafts, update }
}
