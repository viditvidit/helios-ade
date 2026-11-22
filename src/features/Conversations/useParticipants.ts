import { useCallback, useEffect, useState } from "react"
import type { Participant, ParticipantAccess } from "@/shared/participants"

export function useParticipants(access: ParticipantAccess | undefined, threadId: string, running: boolean) {
  const [members, setMembers] = useState<Participant[]>([])
  const [loading, setLoading] = useState(Boolean(access))
  const [error, setError] = useState("")
  const [revision, setRevision] = useState(0)
  const retry = useCallback(() => setRevision(value => value + 1), [])
  useEffect(() => {
    if (!access) return
    let cancelled = false
    setLoading(true); setError("")
    void access.list(threadId).then(value => { if (!cancelled) setMembers(value) }, error => {
      if (!cancelled) setError(`${error instanceof Error ? error.message : String(error)} Retry loading Team.`)
    }).finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [access, threadId, running, revision])
  return { members, setMembers, loading, error, retry }
}
