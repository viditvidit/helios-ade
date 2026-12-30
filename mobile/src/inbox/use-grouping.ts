import AsyncStorage from "@react-native-async-storage/async-storage"
import { useEffect, useState } from "react"

export type Grouping = "activity" | "projects"
const key = "helios.grouping"

/** The list view chosen on this phone. */
export function useGrouping() {
  const [grouping, setGrouping] = useState<Grouping>("activity")
  useEffect(() => {
    AsyncStorage.getItem(key).then(saved => { if (saved === "projects") setGrouping(saved) }, () => { /* Keep Activity. */ })
  }, [])
  return [grouping, (next: Grouping) => {
    setGrouping(next)
    AsyncStorage.setItem(key, next).catch(() => { /* The choice still holds until the app closes. */ })
  }] as const
}
