import { useCallback, useEffect, useRef, useState } from "react"
import type { WorkspaceRunner } from "@/shared/runner"
import {
  deriveScratchpadTitle,
  emptyScratchpadBoard,
  type Scratchpad,
  type ScratchpadBoard,
  type ScratchpadImage,
  type SaveScratchpadInput,
} from "@/shared/scratchpads"
import { mentionedScratchpadIds } from "@/shared/scratchpadMentions"
import { uid } from "@/features/Sessions"

export type ScratchpadDraft = {
  draftId: string
  projectId: string
  title: string
  markdown: string
  board: ScratchpadBoard
  images: ScratchpadImage[]
  updatedAt: number
}

export type ScratchpadSaveState = {
  status: "idle" | "saving" | "saved" | "error"
  error?: string
}

const DRAFT_STORAGE_KEY = "helios.scratchpadDrafts.v2"

function loadDrafts(): Record<string, ScratchpadDraft[]> {
  try {
    const raw = JSON.parse(localStorage.getItem(DRAFT_STORAGE_KEY) ?? "{}")
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {}
    return raw as Record<string, ScratchpadDraft[]>
  } catch {
    return {}
  }
}

function saveDrafts(drafts: Record<string, ScratchpadDraft[]>) {
  try {
    localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(drafts))
  } catch {
    // Keep drafts in memory if local storage is unavailable.
  }
}

export function useProjectScratchpads(projectId: string | undefined, runner: WorkspaceRunner | undefined) {
  const [draftsByProject, setDraftsByProject] = useState<Record<string, ScratchpadDraft[]>>(loadDrafts)
  const [padsByProject, setPadsByProject] = useState<Record<string, Scratchpad[]>>({})
  const [saveStates, setSaveStates] = useState<Record<string, ScratchpadSaveState>>({})
  const [loads, setLoads] = useState<Record<string, { loading: boolean; error?: string }>>({})

  const padsRef = useRef(padsByProject)
  const draftsRef = useRef(draftsByProject)
  const runnerRef = useRef(runner)
  const refreshSeq = useRef(new Map<string, number>())
  const mutationSeq = useRef(0)
  const mutatedAt = useRef(new Map<string, number>())
  const deletedAt = useRef(new Map<string, number>())
  const timers = useRef(new Map<string, number>())
  const queues = useRef(new Map<string, Promise<void>>())
  const saveErrors = useRef(new Map<string, string>())
  const pendingIds = useRef(new Map<string, string>())
  // Rendered snapshots wait here and are saved only with the exact board they show.
  const pendingSnapshots = useRef(new Map<string, { board: ScratchpadBoard; snapshots: NonNullable<SaveScratchpadInput["snapshots"]> }>())

  padsRef.current = padsByProject
  draftsRef.current = draftsByProject
  runnerRef.current = runner

  useEffect(() => {
    saveDrafts(draftsByProject)
  }, [draftsByProject])

  useEffect(() => () => {
    for (const timer of timers.current.values()) window.clearTimeout(timer)
    timers.current.clear()
  }, [])

  const refresh = useCallback(async (targetProjectId = projectId) => {
    const load = runnerRef.current?.scratchpads
    if (!targetProjectId || !load) return
    const seq = (refreshSeq.current.get(targetProjectId) ?? 0) + 1
    refreshSeq.current.set(targetProjectId, seq)
    const startedAt = mutationSeq.current
    const isLatest = () => refreshSeq.current.get(targetProjectId) === seq
    setLoads(current => ({ ...current, [targetProjectId]: { loading: true } }))
    let loadError: string | undefined
    try {
      const entries = await load(targetProjectId)
      if (!isLatest()) return
      const dirty = new Set<string>([...timers.current.keys(), ...queues.current.keys()])
      const isLocallyNewer = (id: string) => dirty.has(id) || (mutatedAt.current.get(id) ?? 0) > startedAt
      const isDeletedSinceStart = (id: string) => (deletedAt.current.get(id) ?? 0) > startedAt
      setPadsByProject(current => {
        const localList = current[targetProjectId] ?? []
        const localById = new Map(localList.map(pad => [pad.id, pad]))
        const merged: Scratchpad[] = []
        const seen = new Set<string>()
        for (const entry of entries) {
          if (isDeletedSinceStart(entry.id)) continue
          seen.add(entry.id)
          const local = localById.get(entry.id)
          merged.push(local && (isLocallyNewer(entry.id) || local.revision > entry.revision) ? local : entry)
        }
        for (const local of localList) {
          if (!seen.has(local.id) && isLocallyNewer(local.id) && !isDeletedSinceStart(local.id)) merged.push(local)
        }
        merged.sort((a, b) => b.updatedAt - a.updatedAt)
        return { ...current, [targetProjectId]: merged }
      })
      // Reloading replaces clean local entries with saved versions, so earlier save failures no longer apply to them.
      const cleanIds = new Set(entries.filter(entry => !isLocallyNewer(entry.id) && !isDeletedSinceStart(entry.id)).map(entry => entry.id))
      for (const id of cleanIds) saveErrors.current.delete(id)
      setSaveStates(current => Object.fromEntries(Object.entries(current).filter(([id, state]) => state.status !== "error" || !cleanIds.has(id))))
    } catch (error) {
      loadError = error instanceof Error ? error.message : String(error)
    } finally {
      if (isLatest()) setLoads(current => ({ ...current, [targetProjectId]: { loading: false, error: loadError } }))
    }
  }, [projectId])

  useEffect(() => {
    if (!projectId || !runner?.scratchpads) return
    void refresh(projectId)
  }, [projectId, runner?.scratchpads, refresh])

  const enqueueSave = useCallback((targetProjectId: string, padId: string) => {
    const previous = queues.current.get(padId) ?? Promise.resolve()
    const next = previous.catch(() => {}).then(async () => {
      const pad = padsRef.current[targetProjectId]?.find(entry => entry.id === padId)
      const save = runnerRef.current?.saveScratchpad
      if (!pad || !save || deletedAt.current.has(padId)) return
      const pending = pendingSnapshots.current.get(padId)
      const snapshots = pending?.board === pad.board ? pending.snapshots : undefined
      setSaveStates(current => ({ ...current, [padId]: { status: "saving" } }))
      try {
        const saved = await save({
          ...(snapshots ? { snapshots } : {}),
          id: pad.id,
          projectId: targetProjectId,
          title: deriveScratchpadTitle(pad.title, pad.markdown),
          markdown: pad.markdown,
          board: pad.board,
          images: pad.images,
          expectedRevision: pad.revision,
        })
        if (deletedAt.current.has(padId)) return
        mutatedAt.current.set(padId, ++mutationSeq.current)
        setPadsByProject(current => {
          const list = current[targetProjectId] ?? []
          const nextList = list.map(entry => {
            if (entry.id !== padId) return entry
            const editedAgain = entry.markdown !== pad.markdown ||
              entry.title !== pad.title ||
              entry.board !== pad.board ||
              entry.images !== pad.images
            // Keep the local board object so snapshot matching by identity keeps working after the save.
            return editedAgain
              ? { ...entry, revision: saved.revision, updatedAt: saved.updatedAt, snapshots: saved.snapshots }
              : { ...saved, board: entry.board }
          })
          return { ...current, [targetProjectId]: nextList.sort((a, b) => b.updatedAt - a.updatedAt) }
        })
        if (snapshots && pendingSnapshots.current.get(padId) === pending) pendingSnapshots.current.delete(padId)
        saveErrors.current.delete(padId)
        setSaveStates(current => ({ ...current, [padId]: { status: "saved" } }))
      } catch (error) {
        if (deletedAt.current.has(padId)) return
        const message = error instanceof Error ? error.message : String(error)
        saveErrors.current.set(padId, message)
        setSaveStates(current => ({ ...current, [padId]: { status: "error", error: message } }))
        throw error
      }
    })
    const tracked = next.catch(() => {}).finally(() => {
      if (queues.current.get(padId) === tracked) queues.current.delete(padId)
    })
    queues.current.set(padId, tracked)
    return next
  }, [])

  const scheduleAutosave = useCallback((targetProjectId: string, padId: string) => {
    const existing = timers.current.get(padId)
    if (existing) window.clearTimeout(existing)
    pendingIds.current.set(padId, targetProjectId)
    setSaveStates(current => ({ ...current, [padId]: { status: "saving" } }))
    const timer = window.setTimeout(() => {
      timers.current.delete(padId)
      pendingIds.current.delete(padId)
      void enqueueSave(targetProjectId, padId).catch(() => {})
    }, 600)
    timers.current.set(padId, timer)
  }, [enqueueSave])

  const createDraft = useCallback((targetProjectId = projectId) => {
    if (!targetProjectId) return
    const draft: ScratchpadDraft = {
      draftId: uid(),
      projectId: targetProjectId,
      title: "",
      markdown: "",
      board: emptyScratchpadBoard(),
      images: [],
      updatedAt: Date.now(),
    }
    setDraftsByProject(current => ({
      ...current,
      [targetProjectId]: [draft, ...(current[targetProjectId] ?? [])],
    }))
    return draft
  }, [projectId])

  const updateDraft = useCallback((targetProjectId: string, draftId: string, patch: Partial<Omit<ScratchpadDraft, "draftId" | "projectId">>) => {
    setDraftsByProject(current => ({
      ...current,
      [targetProjectId]: (current[targetProjectId] ?? []).map(draft =>
        draft.draftId === draftId ? { ...draft, ...patch, updatedAt: Date.now() } : draft),
    }))
  }, [])

  const discardDraft = useCallback((targetProjectId: string, draftId: string) => {
    setDraftsByProject(current => ({
      ...current,
      [targetProjectId]: (current[targetProjectId] ?? []).filter(draft => draft.draftId !== draftId),
    }))
  }, [])

  const saveDraft = useCallback(async (targetProjectId: string, draftId: string) => {
    const save = runnerRef.current?.saveScratchpad
    if (!save) throw new Error("Connect to the hub to save scratchpads.")
    const draft = draftsRef.current[targetProjectId]?.find(entry => entry.draftId === draftId)
    if (!draft) throw new Error("This draft is no longer available.")
    const saved = await save({
      projectId: targetProjectId,
      title: deriveScratchpadTitle(draft.title, draft.markdown),
      markdown: draft.markdown,
      board: draft.board,
      images: draft.images,
    })
    setDraftsByProject(current => ({
      ...current,
      [targetProjectId]: (current[targetProjectId] ?? []).filter(entry => entry.draftId !== draftId),
    }))
    deletedAt.current.delete(saved.id)
    mutatedAt.current.set(saved.id, ++mutationSeq.current)
    setPadsByProject(current => ({
      ...current,
      [targetProjectId]: [saved, ...(current[targetProjectId] ?? []).filter(entry => entry.id !== saved.id)]
        .sort((a, b) => b.updatedAt - a.updatedAt),
    }))
    setSaveStates(current => ({ ...current, [saved.id]: { status: "saved" } }))
    return saved
  }, [])

  const updatePad = useCallback((targetProjectId: string, padId: string, patch: Partial<Pick<Scratchpad, "title" | "markdown" | "board" | "images">>) => {
    if (deletedAt.current.has(padId)) return
    if (!padsRef.current[targetProjectId]?.some(pad => pad.id === padId)) return
    mutatedAt.current.set(padId, ++mutationSeq.current)
    setPadsByProject(current => ({
      ...current,
      [targetProjectId]: (current[targetProjectId] ?? []).map(pad =>
        pad.id === padId ? { ...pad, ...patch, updatedAt: Date.now() } : pad),
    }))
    scheduleAutosave(targetProjectId, padId)
  }, [scheduleAutosave])

  /** Saves rendered snapshots if they still show the pad's current board and differ from the saved ones. */
  const setSnapshots = useCallback((targetProjectId: string, padId: string, board: ScratchpadBoard, snapshots: NonNullable<SaveScratchpadInput["snapshots"]>) => {
    if (deletedAt.current.has(padId)) return
    const pad = padsRef.current[targetProjectId]?.find(entry => entry.id === padId)
    if (!pad || pad.board !== board) return
    const current = pad.snapshots.filter(snapshot => snapshot.revision === pad.revision)
    const unchanged = current.length === snapshots.length &&
      snapshots.every(snapshot => current.some(entry => entry.frameId === snapshot.frameId && entry.hash === snapshot.hash))
    if (unchanged) return
    pendingSnapshots.current.set(padId, { board, snapshots })
    scheduleAutosave(targetProjectId, padId)
  }, [scheduleAutosave])

  const retrySave = useCallback((targetProjectId: string, padId: string) => {
    const timer = timers.current.get(padId)
    if (timer) {
      window.clearTimeout(timer)
      timers.current.delete(padId)
      pendingIds.current.delete(padId)
    }
    return enqueueSave(targetProjectId, padId)
  }, [enqueueSave])

  const flushForPrompt = useCallback(async (targetProjectId: string | undefined, prompt: string) => {
    if (!targetProjectId) return
    const ids = mentionedScratchpadIds(prompt)
    if (!ids.length) return
    await Promise.all(ids.map(async id => {
      const timer = timers.current.get(id)
      if (timer && pendingIds.current.get(id) === targetProjectId) {
        window.clearTimeout(timer)
        timers.current.delete(id)
        pendingIds.current.delete(id)
        await enqueueSave(targetProjectId, id)
      } else {
        await queues.current.get(id)
      }
      // A failed save leaves unsaved edits that the hub would not supply, so hold the prompt until the user saves or reloads.
      if (deletedAt.current.has(id)) return
      const failed = saveErrors.current.get(id)
      if (failed) {
        const title = padsRef.current[targetProjectId]?.find(pad => pad.id === id)?.title || "A mentioned scratchpad"
        throw new Error(`${title} has unsaved changes (${failed}). Retry the save in the scratchpad, then send again.`)
      }
    }))
  }, [enqueueSave])

  const deletePad = useCallback(async (targetProjectId: string, padId: string) => {
    const remove = runnerRef.current?.deleteScratchpad
    if (!remove) throw new Error("Connect to the hub to delete scratchpads.")
    const timer = timers.current.get(padId)
    if (timer) {
      window.clearTimeout(timer)
      timers.current.delete(padId)
      pendingIds.current.delete(padId)
    }
    await queues.current.get(padId)?.catch(() => {})
    queues.current.delete(padId)
    pendingSnapshots.current.delete(padId)
    await remove(targetProjectId, padId)
    mutatedAt.current.delete(padId)
    deletedAt.current.set(padId, ++mutationSeq.current)
    const lateTimer = timers.current.get(padId)
    if (lateTimer) {
      window.clearTimeout(lateTimer)
      timers.current.delete(padId)
      pendingIds.current.delete(padId)
    }
    setPadsByProject(current => ({
      ...current,
      [targetProjectId]: (current[targetProjectId] ?? []).filter(pad => pad.id !== padId),
    }))
    saveErrors.current.delete(padId)
    setSaveStates(current => {
      const next = { ...current }
      delete next[padId]
      return next
    })
  }, [])

  const padsFor = useCallback((targetProjectId?: string) => targetProjectId ? padsByProject[targetProjectId] ?? [] : [], [padsByProject])
  const draftsFor = useCallback((targetProjectId?: string) => targetProjectId ? draftsByProject[targetProjectId] ?? [] : [], [draftsByProject])

  return {
    drafts: projectId ? draftsByProject[projectId] ?? [] : [],
    pads: projectId ? padsByProject[projectId] ?? [] : [],
    padsFor,
    draftsFor,
    saveStates,
    loads,
    loading: projectId ? loads[projectId]?.loading ?? false : false,
    loadError: projectId ? loads[projectId]?.error ?? "" : "",
    refresh,
    createDraft,
    updateDraft,
    discardDraft,
    saveDraft,
    updatePad,
    retrySave,
    setSnapshots,
    flushForPrompt,
    deletePad,
  }
}

export type ProjectScratchpadsStore = ReturnType<typeof useProjectScratchpads>
