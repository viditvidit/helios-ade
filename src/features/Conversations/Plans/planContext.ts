import { createContext } from "react"

export const OpenPlan = createContext<((markdown: string) => void) | undefined>(undefined)
export const OpenedPlans = createContext<ReadonlySet<string>>(new Set())
