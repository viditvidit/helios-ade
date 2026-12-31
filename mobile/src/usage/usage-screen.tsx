import { useEffect, useState } from "react"
import { RefreshControl, ScrollView } from "react-native"
import { hub, useConnection, useUsage } from "@/hub"
import { useTheme } from "@/ui/theme"
import { UsageAccounts } from "./usage-accounts"

export function UsageScreen() {
  const theme = useTheme()
  const live = useConnection().state === "live"
  const { refreshing } = useUsage()
  // Only a pull shows the spinner. Background checks say so in the list.
  const [pulled, setPulled] = useState(false)

  useEffect(() => { if (live) hub.checkUsage() }, [live])
  useEffect(() => { if (!refreshing) setPulled(false) }, [refreshing])

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ flex: 1, backgroundColor: theme.background }}
      contentContainerStyle={{ paddingTop: 12, paddingBottom: 40 }}
      refreshControl={(
        <RefreshControl
          refreshing={pulled && refreshing}
          tintColor={theme.muted}
          onRefresh={() => {
            setPulled(true)
            hub.refreshUsage()
          }}
        />
      )}
    >
      <UsageAccounts />
    </ScrollView>
  )
}
