import { Folder01Icon } from "@hugeicons/core-free-icons"
import type { PhoneFile, PhoneFolder } from "@helios/shared/phone"
import { Stack, useLocalSearchParams, useRouter } from "expo-router"
import { useEffect, useState } from "react"
import { ActivityIndicator, Platform, ScrollView, Text } from "react-native"
import { hub } from "@/hub"
import { errorMessage } from "@/pairing/pair-link"
import { FileTypeIcon } from "@/ui/file-type-icon"
import { Icon } from "@/ui/icon"
import { SheetRow } from "@/ui/sheet-row"
import { useTheme } from "@/ui/theme"

export default function Files() {
  const router = useRouter()
  const theme = useTheme()
  const { id, path = "", kind } = useLocalSearchParams<{ id: string; path?: string; kind?: string }>()
  const [data, setData] = useState<PhoneFile | PhoneFolder>()
  const [error, setError] = useState<string>()
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let current = true
    setError(undefined)
    setData(undefined)
    const read = kind === "file" ? hub.readFile(id, path) : hub.listFiles(id, path)
    void read.then(value => {
      if (current) setData(value)
    }, reason => {
      if (current) setError(errorMessage(reason, "Couldn’t open this path."))
    })
    return () => { current = false }
  }, [id, path, kind, revision])

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingVertical: 14 }}>
      <Stack.Screen.Title>{path.split("/").at(-1) || "Files"}</Stack.Screen.Title>
      {!data && !error && <ActivityIndicator color={theme.muted} />}
      {error && <SheetRow title="Try again" subtitle={error} subtitleColor="destructive" onPress={() => setRevision(value => value + 1)} />}
      {data && "entries" in data && (data.entries.length ? data.entries.map(entry => (
        <SheetRow key={entry.path} title={entry.name} chevron={entry.kind === "folder"}
          icon={entry.kind === "folder" ? <Icon icon={Folder01Icon} size={21} /> : <FileTypeIcon path={entry.path} size={20} />}
          onPress={() => router.push({ pathname: "/files/[id]", params: { id, path: entry.path, kind: entry.kind } })}
        />
      )) : <SheetRow title="This folder is empty" />)}
      {data && "content" in data && (data.content ? (
        <Text selectable style={{ paddingHorizontal: 18, fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace", fontSize: 14, lineHeight: 21, color: theme.foreground }}>
          {data.content}
        </Text>
      ) : <SheetRow title="This file is empty" />)}
      {data?.truncated && <Text style={{ padding: 18, color: theme.muted }}>
        {"entries" in data ? "Showing the first 500 entries." : "Showing the first 128 KiB."}
      </Text>}
    </ScrollView>
  )
}
