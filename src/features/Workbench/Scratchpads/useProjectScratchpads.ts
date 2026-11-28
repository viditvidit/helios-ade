import { useCallback, useEffect, useRef, useState } from "react"
import type { WorkspaceRunner } from "@/shared/runner"
import {
  deriveScratchpadTitle,
  emptyScratchpadBoard,
  type Scratchpad,
  type ScratchpadBoard,
  type ScratchpadImage,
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

/** Two connected shapes to start a board. */
export function starterScratchpadBoard(board: ScratchpadBoard): ScratchpadBoard {
  const start = `shape-${uid().slice(0, 8)}`
  const step = `shape-${uid().slice(0, 8)}`
  return {
    ...board,
    nodes: [
      ...board.nodes,
      { id: start, kind: "shape", shape: "stadium", label: "Start", x: 40, y: 40 },
      { id: step, kind: "shape", shape: "rect", label: "Process", x: 40, y: 160 },
    ],
    edges: [...board.edges, { id: `edge-${uid().slice(0, 8)}`, source: start, target: step }],
  }
}

export function useProjectScratchpads(projectId: string | undefined, runner: WorkspaceRunner | undefined) {
  const [draftsByProject, setDraftsByProject] = useState<Record<string, ScratchpadDraft[]>>(loadDrafts)
  const [padsByProject, setPadsByProject] = useState<Record<string, Scratchpad[]>>({})
  const [saveStates, setSaveStates] = useState<Record<string, ScratchpadSaveState>>({})
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState("")

  const padsRef = useRef(padsByProject)
  const draftsRef = useRef(draftsByProject)
  const runnerRef = useRef(runner)
  const timers = useRef(new Map<string, number>())
  const queues = useRef(new Map<string, Promise<void>>())
  const pendingIds = useRef(new Map<string, string>())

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
    setLoading(true)
    setLoadError("")
    try {
      const entries = await load(targetProjectId)
      setPadsByProject(current => ({ ...current, [targetProjectId]: entries }))
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : String(error))
    } finally {
      setLoading(false)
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
      if (!pad || !save) return
      setSaveStates(current => ({ ...current, [padId]: { status: "saving" } }))
      try {
        const saved = await save({
          id: pad.id,
          projectId: targetProjectId,
          title: deriveScratchpadTitle(pad.title, pad.markdown),
          markdown: pad.markdown,
          board: pad.board,
          images: pad.images,
          expectedRevision: pad.revision,
        })
        setPadsByProject(current => {
          const list = current[targetProjectId] ?? []
          const nextList = list.map(entry => {
            if (entry.id !== padId) return entry
            const editedAgain = entry.markdown !== pad.markdown ||
              entry.title !== pad.title ||
              entry.board !== pad.board ||
              entry.images !== pad.images
            return editedAgain ? { ...entry, revision: saved.revision, updatedAt: saved.updatedAt } : saved
          })
          return { ...current, [targetProjectId]: nextList.sort((a, b) => b.updatedAt - a.updatedAt) }
        })
        setSaveStates(current => ({ ...current, [padId]: { status: "saved" } }))
      } catch (error) {
        setSaveStates(current => ({
          ...current,
          [padId]: { status: "error", error: error instanceof Error ? error.message : String(error) },
        }))
        throw error
      }
    })
    const tracked = next.catch(() => {})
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
    setPadsByProject(current => ({
      ...current,
      [targetProjectId]: [saved, ...(current[targetProjectId] ?? []).filter(entry => entry.id !== saved.id)]
        .sort((a, b) => b.updatedAt - a.updatedAt),
    }))
    setSaveStates(current => ({ ...current, [saved.id]: { status: "saved" } }))
    return saved
  }, [])

  const updatePad = useCallback((targetProjectId: string, padId: string, patch: Partial<Pick<Scratchpad, "title" | "markdown" | "board" | "images">>) => {
    setPadsByProject(current => ({
      ...current,
      [targetProjectId]: (current[targetProjectId] ?? []).map(pad =>
        pad.id === padId ? { ...pad, ...patch, updatedAt: Date.now() } : pad),
    }))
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
        await enqueueSave(targetProjectId, id).catch(() => {})
      } else {
        await queues.current.get(id)?.catch(() => {})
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
    await remove(targetProjectId, padId)
    setPadsByProject(current => ({
      ...current,
      [targetProjectId]: (current[targetProjectId] ?? []).filter(pad => pad.id !== padId),
    }))
    setSaveStates(current => {
      const next = { ...current }
      delete next[padId]
      return next
    })
  }, [])

  return {
    drafts: projectId ? draftsByProject[projectId] ?? [] : [],
    pads: projectId ? padsByProject[projectId] ?? [] : [],
    saveStates,
    loading,
    loadError,
    refresh,
    createDraft,
    updateDraft,
    discardDraft,
    saveDraft,
    updatePad,
    retrySave,
    flushForPrompt,
    deletePad,
  }
}

export type ProjectScratchpadsStore = ReturnType<typeof useProjectScratchpads>
