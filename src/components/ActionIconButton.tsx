import { AlertCircleIcon, Tick02Icon } from "@hugeicons/core-free-icons"
import { useEffect, useRef, useState, type ComponentProps } from "react"
import { IconButton } from "@/components/IconButton"
import { Icon } from "@/components/ui/icon"

/** A quiet icon control that confirms its action with a green check, or shows that it failed, in place. */
export function ActionIconButton({ icon, label, done, failed, action }: {
  icon: ComponentProps<typeof Icon>["icon"]; label: string; done: string; failed: string; action: () => Promise<unknown>
}) {
  const [state, setState] = useState<"done" | "failed">()
  const reset = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(reset.current), [])
  const running = useRef(false)
  const current = state === "done" ? done : state === "failed" ? failed : label

  async function run() {
    // A second click during a slow save would write a second file.
    if (running.current) return
    running.current = true
    try {
      await action()
      setState("done")
    } catch {
      setState("failed")
    } finally {
      running.current = false
      clearTimeout(reset.current)
      reset.current = setTimeout(() => setState(undefined), 1800)
    }
  }

  return <IconButton label={current} title={current} size="icon-xs" data-copy-state={state}
    className="cursor-pointer text-muted-foreground hover:bg-transparent hover:text-foreground focus-visible:bg-accent" onClick={() => void run()}>
    <Icon icon={state === "done" ? Tick02Icon : state === "failed" ? AlertCircleIcon : icon}
      className={state === "done" ? "text-(--success)" : state === "failed" ? "text-destructive" : undefined} />
  </IconButton>
}
