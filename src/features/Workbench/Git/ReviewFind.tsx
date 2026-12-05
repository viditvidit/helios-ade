import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"
import { FileFind } from "../Files/FileFind"
import { DiffSource, useFileDiff, type FileRevision } from "../Files/FileDiff"
import { fileType } from "../Files/FileTypeIcon"
import type { SourceMatch } from "../Files/CodeLines"

type Block = { id: string; group: number; order: number; part: number; text: string }
type Hit = SourceMatch & { id: string }

export function useReviewFind() {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(false)
  const [blocks, setBlocks] = useState<Block[]>([])
  const [match, setMatch] = useState<SourceMatch>()
  const register = useCallback((block: Block) => {
    setBlocks(current => [...current, block].sort((a, b) => a.group - b.group || a.order - b.order || a.part - b.part))
    return () => setBlocks(current => current.filter(item => item !== block))
  }, [])
  const text = useMemo(() => blocks.map(block => block.text).join("\n"), [blocks])
  let offset = 0
  let hit: Hit | undefined
  for (const block of blocks) {
    if (match && match.start >= offset && match.start < offset + block.text.length) {
      hit = { id: block.id, start: match.start - offset, end: match.end - offset }
      break
    }
    offset += block.text.length + 1
  }
  return { active: open && active, setOpen, register: open && active ? register : undefined, hit, control:
    <FileFind label="Find in changes" open={open} onQueryActive={setActive} onOpenChange={setOpen} text={text} onMatch={setMatch} /> }
}

export const ReviewFindContext = createContext<Pick<ReturnType<typeof useReviewFind>, "register" | "hit">>({ register: undefined, hit: undefined })

export function ReviewDiff({ directory, path, revision, wrap, order, group = 0, part = 0, refreshKey, excerpt }: {
  directory: string; path: string; revision: FileRevision; wrap: boolean; order: number; group?: number; part?: number; refreshKey?: number; excerpt?: boolean
}) {
  const result = useFileDiff(directory, path, revision, false, undefined, refreshKey, excerpt)
  const { register, hit } = useContext(ReviewFindContext)
  const id = JSON.stringify([path, group, order, part])
  const text = result.view?.text
  useEffect(() => text && register ? register({ id, group, order, part, text }) : undefined, [id, group, order, part, register, text])
  const match = hit?.id === id ? hit : undefined
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (match) ref.current?.querySelector("mark")?.scrollIntoView({ block: "center", inline: "nearest" })
  }, [match?.start, match?.end])
  return <div ref={ref}><DiffSource {...result} grammar={fileType(path).grammar} wrap={wrap} match={match} /></div>
}
