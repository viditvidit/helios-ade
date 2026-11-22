import { Toast } from "radix-ui"
import { createContext, useCallback, useContext, useState } from "react"
import type { ReactNode } from "react"

type Notify = (text: string, error?: boolean) => void
const ToastContext = createContext<Notify>(() => {})

export function useToast() { return useContext(ToastContext) }

export function ToastProvider({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState<{ id: number; text: string; error?: boolean }>()
  const notify = useCallback<Notify>((text, error) => setNotice(current => ({ id: (current?.id ?? 0) + 1, text, error })), [])
  return <Toast.Provider duration={5000}>
    <ToastContext.Provider value={notify}>
      {children}
    </ToastContext.Provider>
    {notice && <Toast.Root key={notice.id} type={notice.error ? "foreground" : "background"} className="flex items-start gap-3 rounded-xl border bg-popover p-4 text-sm text-popover-foreground shadow-lg">
      <Toast.Description className={notice.error ? "flex-1 wrap-anywhere text-destructive" : "flex-1 wrap-anywhere"}>{notice.text}</Toast.Description>
      <Toast.Close className="shrink-0 rounded px-1 focus-visible:ring-2" aria-label="Dismiss notification">×</Toast.Close>
    </Toast.Root>}
    <Toast.Viewport className="fixed top-14 right-4 z-[100] w-[min(23rem,calc(100vw-2rem))] outline-none" />
  </Toast.Provider>
}
