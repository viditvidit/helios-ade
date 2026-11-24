import { createContext, useContext } from "react"
import { Button } from "@/components/ui/button"

export const OpenUpdatesContext = createContext<(() => void) | undefined>(undefined)

export function OpenUpdates() {
  const open = useContext(OpenUpdatesContext)
  return open && <Button type="button" size="sm" variant="outline" onClick={open}>Open Updates</Button>
}
