import { PlayIcon } from "@hugeicons/core-free-icons"
import { memo, useContext, useState } from "react"
import { Icon } from "@/components/ui/icon"
import { usePreference } from "@/shared/PreferencesProvider"
import { isReplyVideo, type ReplyMedia } from "@/shared/replyMedia"
import type { WorkspaceRunner } from "@/shared/runner"
import { ChatImage } from "./ChatImage"
import { ImageGallery } from "./ImageGallery"
import { OpenMedia } from "./mediaContext"

type Read = WorkspaceRunner["readAttachment"]

// Thumbnails share one height and take the closest of these shapes, so a tall page or wide strip never leaves empty bars.
const ratios = [16 / 9, 4 / 3, 1, 3 / 4]
const closestRatio = (ratio: number) => ratios.reduce((best, item) => Math.abs(Math.log(item / ratio)) < Math.abs(Math.log(best / ratio)) ? item : best)
// Returning to a chat lays out its thumbnails at their measured shape instead of resizing them after they load.
const measured = new Map<string, number>()

function MediaCard({ file, read, open }: { file: ReplyMedia; read?: Read; open: () => void }) {
  const [ratio, setRatio] = useState(measured.get(file.hash) ?? (isReplyVideo(file) ? 16 / 9 : 4 / 3))
  const label = file.caption ?? file.name
  function measure({ currentTarget: image }: React.SyntheticEvent<HTMLImageElement>) {
    if (!image.naturalWidth || !image.naturalHeight) return
    const shape = closestRatio(image.naturalWidth / image.naturalHeight)
    measured.set(file.hash, shape)
    setRatio(shape)
  }
  // Grow in proportion to each shape so cards on the same line keep a common height.
  return <li className="relative min-w-0 overflow-hidden rounded-lg border border-border/30 bg-muted/40"
    style={{ aspectRatio: ratio, flex: `${ratio} 1 ${4.5 * ratio}rem`, maxWidth: `${7 * ratio}rem` }}>
    <div className="absolute inset-0 grid place-items-center [&_img]:absolute [&_img]:inset-0 [&_img]:object-cover [&_img]:object-top">
      {isReplyVideo(file) ? <button type="button" disabled={!read} aria-label={`Play ${label}`} onClick={open}
        className="relative grid size-full place-items-center rounded-lg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
        <ChatImage source={file.hash} alt="" poster={file.mimeType} readAttachment={read} thumbnail onLoad={measure} />
        <span className="absolute grid size-8 place-items-center rounded-full border border-border/30 bg-card/90"><Icon icon={PlayIcon} /></span>
      </button> : <ChatImage source={file.hash} alt={label} attachment={file.mimeType} readAttachment={read} thumbnail onOpen={open} onLoad={measure} />}
    </div>
  </li>
}

/** Images and videos an agent attached to its reply with `helios_attach`. */
export const ReplyMediaList = memo(function ReplyMediaList({ files, read }: { files: ReplyMedia[]; read?: Read }) {
  const [selected, setSelected] = useState<number>()
  const openInSidebar = useContext(OpenMedia)
  const sidebar = usePreference(state => state.preferences.replyMediaOpenIn === "sidebar")
  if (!files.length) return null
  const items = files.map(file => ({ file }))

  return <section aria-label="Images and videos in this reply" className="min-w-0">
    <ul className="flex flex-wrap gap-2">
      {files.map((file, index) => <MediaCard key={`${file.hash}:${index}`} file={file} read={read} open={() => {
        if (sidebar && openInSidebar) return openInSidebar(items, index)
        setSelected(index)
      }} />)}
    </ul>
    <ImageGallery items={items} read={read} selected={selected} select={setSelected} />
  </section>
})
