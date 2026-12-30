import { Alert02Icon, Cancel01Icon, CheckmarkCircle02Icon, InformationCircleIcon } from "@hugeicons/core-free-icons"
import { Toast as ToastPrimitive } from "radix-ui"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { dismissToast, useToasts, type ToastTone } from "@/shared/toasts"

/** The icon carries the tone; it has no background or ring. */
const tones: Record<ToastTone, { icon: typeof Alert02Icon; className: string }> = {
  info: { icon: InformationCircleIcon, className: "text-muted-foreground" },
  success: { icon: CheckmarkCircle02Icon, className: "text-(--success)" },
  warning: { icon: Alert02Icon, className: "text-amber-700 dark:text-amber-500" },
  low: { icon: Alert02Icon, className: "text-destructive" },
}

export function ToastHost() {
  const toasts = useToasts()
  return <ToastPrimitive.Provider swipeDirection="right" duration={7000} label="Notifications">
    {toasts.map(toast => {
      const tone = tones[toast.tone]
      return <ToastPrimitive.Root key={toast.id} data-browser-overlay duration={toast.persistent ? Infinity : undefined} onOpenChange={open => { if (!open) dismissToast(toast.id) }}
        className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-2.5 gap-y-2 rounded-xl border border-border/30 bg-popover p-3 text-[13px] text-popover-foreground shadow-[0_8px_24px_rgb(0_0_0/.15)] dark:shadow-[0_8px_24px_rgb(0_0_0/.45)] data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-bottom-2 data-[swipe=end]:animate-out data-[swipe=end]:fade-out-0 motion-reduce:animate-none">
        <Icon icon={tone.icon} size={16} className={`mt-px ${tone.className}`} />
        <div className="grid min-w-0 gap-0.5">
          <ToastPrimitive.Title className="font-medium wrap-anywhere">{toast.title}</ToastPrimitive.Title>
          {toast.description && <ToastPrimitive.Description className="text-[12px] wrap-anywhere text-muted-foreground">{toast.description}</ToastPrimitive.Description>}
        </div>
        <ToastPrimitive.Close aria-label="Dismiss notification" className="grid size-5 cursor-pointer place-items-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"><Icon icon={Cancel01Icon} size={13} /></ToastPrimitive.Close>
        {toast.actions?.length ? <div className="col-start-2 col-end-4 flex flex-wrap gap-1.5">
          {toast.actions.map((action, index) => <ToastPrimitive.Action asChild altText={action.label} key={action.label}>
            <Button type="button" size="xs" variant={index === toast.actions!.length - 1 ? "default" : "outline"} onClick={action.run}>{action.label}</Button>
          </ToastPrimitive.Action>)}
        </div> : null}
      </ToastPrimitive.Root>
    })}
    <ToastPrimitive.Viewport className="fixed end-4 bottom-4 z-[60] flex w-[min(340px,calc(100vw-2rem))] flex-col gap-2 outline-none" />
  </ToastPrimitive.Provider>
}
