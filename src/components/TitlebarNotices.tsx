import { Alert02Icon, Loading03Icon, InformationCircleIcon } from "@hugeicons/core-free-icons"
import { Popover } from "radix-ui"
import { useChatNotices } from "@/shared/ChatNotices"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"

const noticeTone = {
  error: "text-destructive",
  warning: "text-(--waiting)",
  info: "text-muted-foreground",
}

export function TitlebarNotices() {
  const state = useChatNotices()
  if (!state?.notices.length) return null
  const { notices, opening, setOpening } = state
  const busy = notices.some(notice => notice.busy)
  const alert = notices.some(notice => notice.tone !== "info")
  const label = busy ? "Worktree activity and notices" : "Notices"
  return <Popover.Root open={Boolean(opening)} onOpenChange={open => setOpening(open ? "manual" : undefined)}>
    <Popover.Trigger asChild>
      <IconButton className={`relative shrink-0 rounded-md focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring ${alert ? "text-destructive" : "text-primary"}`} label={`${label} (${notices.length})`} title={label}>
        <Icon icon={busy ? Loading03Icon : alert ? Alert02Icon : InformationCircleIcon} className={busy ? "motion-safe:animate-spin" : undefined} />
        {notices.length > 1 && <span aria-hidden="true" className={`absolute -top-0.5 -right-0.5 grid min-w-3.5 place-items-center rounded-full px-1 text-[9px] leading-[14px] font-medium ${alert ? "bg-destructive text-white" : "bg-primary text-primary-foreground"}`}>{notices.length}</span>}
      </IconButton>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content
        onOpenAutoFocus={event => { if (opening === "automatic") event.preventDefault() }}
        onCloseAutoFocus={event => { if (document.activeElement !== document.body) event.preventDefault() }}
        align="end" sideOffset={5} aria-label="Notices" className="z-50 max-h-(--radix-popover-content-available-height) w-[min(360px,var(--radix-popover-content-available-width))] overflow-auto rounded-2xl border border-border/30 bg-popover p-1.5 text-popover-foreground shadow-xl">
        <ul className="flex flex-col gap-1">
          {notices.map(notice => <li key={notice.id} role={notice.tone === "info" ? "status" : "alert"} className="flex flex-wrap items-start gap-2 rounded-xl px-2.5 py-2 text-[length:13px]">
            <span className={`min-w-0 flex-1 wrap-anywhere ${noticeTone[notice.tone]}`}>{notice.text}</span>
            {notice.action && <Button size="xs" variant="outline" disabled={notice.action.disabled} onClick={() => void notice.action?.run()}>{notice.action.label}</Button>}
            {notice.dismiss && <Button size="xs" variant="ghost" onClick={notice.dismiss}>{notice.dismissLabel ?? "Dismiss"}</Button>}
          </li>)}
        </ul>
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
}
