import { Cancel01Icon } from "@hugeicons/core-free-icons"
import { attachmentBytes, attachmentLimit, textAttachmentBytes } from "@helios/shared/chatAttachments"
import { rasterMimeType, sanitizeAttachmentName } from "@helios/shared/chatImages"
import { randomUUID } from "expo-crypto"
import { getDocumentAsync } from "expo-document-picker"
import { File, FileMode } from "expo-file-system"
import * as ImagePicker from "expo-image-picker"
import { useMemo, useSyncExternalStore } from "react"
import { Image, Pressable, ScrollView, Text, View } from "react-native"
import type { DraftAttachment } from "@/hub"
import { discardDraftFile } from "@/hub/attachments"
import { FileTypeIcon } from "@/ui/file-type-icon"
import { Icon } from "@/ui/icon"
import { useTheme } from "@/ui/theme"

function pickedFile(uri: string, name: string, photo: boolean): DraftAttachment {
  const file = new File(uri)
  const handle = file.open(FileMode.ReadOnly)
  try {
    const image = rasterMimeType(handle.readBytesSync(16))
    if (!image && photo) throw new Error("Choose a JPEG, PNG, WebP or GIF image.")
    if (!image && file.size > textAttachmentBytes) throw new Error("Text attachments can be up to 256 KiB each.")
    if (!image) {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(file.bytesSync())
      if (text.includes("\0")) throw new Error("Choose an image or a UTF-8 text file.")
    }
    return { id: randomUUID(), uri, name: sanitizeAttachmentName(name), mimeType: image ?? "text/plain", size: file.size }
  } finally { handle.close() }
}

type AttachmentSource = "photos" | "camera" | "files" | string[]

async function pickAttachments(source: AttachmentSource) {
  // Pasted images arrive as temporary files.
  if (Array.isArray(source)) return source.map((uri, index) => pickedFile(uri, `Pasted image${index ? ` ${index + 1}` : ""}${new File(uri).extension}`, true))
  if (source === "files") {
    const result = await getDocumentAsync({ multiple: true, copyToCacheDirectory: true })
    return (result.assets ?? []).map(asset => pickedFile(asset.uri, asset.name, false))
  }
  if (source === "camera" && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
    throw new Error("Allow camera access in Settings to take a photo.")
  }
  const result = source === "camera"
    ? await ImagePicker.launchCameraAsync({ mediaTypes: ["images"] })
    : await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"], allowsMultipleSelection: true, selectionLimit: attachmentLimit,
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
      })
  return (result.assets ?? []).map(asset => pickedFile(asset.uri, asset.fileName || new File(asset.uri).name, true))
}

type Draft = { items: DraftAttachment[]; error?: string }
const empty: Draft = { items: [] }
const drafts = new Map<string, Draft>()
const listeners = new Set<() => void>()
let generation = 0

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function update(key: string, draft: Draft) {
  if (draft.items.length || draft.error) drafts.set(key, draft)
  else drafts.delete(key)
  for (const listener of listeners) listener()
}

function restoreAttachments(key: string, items: DraftAttachment[]) {
  update(key, { items: [...items, ...(drafts.get(key)?.items ?? [])] })
}

export function clearAttachmentDrafts() {
  generation++
  drafts.clear()
  for (const listener of listeners) listener()
}

export function useAttachments(draftKey: string) {
  const draft = useSyncExternalStore(subscribe, () => drafts.get(draftKey) ?? empty)
  const actions = useMemo(() => {
    const items = () => drafts.get(draftKey)?.items ?? []
    const pick = async (source: AttachmentSource) => {
      const started = generation
      try {
        const picked = await pickAttachments(source)
        if (started !== generation || !picked.length) return
        const next = [...items(), ...picked]
        if (next.length > attachmentLimit) throw new Error(`Attach up to ${attachmentLimit} files per message.`)
        if (next.reduce((total, item) => total + item.size, 0) > attachmentBytes) throw new Error("Attachments can total up to 32 MiB per message.")
        update(draftKey, { items: next })
      } catch (error) {
        if (started !== generation) return
        update(draftKey, { items: items(), error: error instanceof Error ? error.message : "Couldn’t add attachments." })
      }
    }
    return {
      addPhotos: () => { void pick("photos") },
      takePhoto: () => { void pick("camera") },
      addFiles: () => { void pick("files") },
      pasteImages: (uris: string[]) => { void pick(uris) },
      remove(id: string) {
        const file = items().find(item => item.id === id)
        if (file) discardDraftFile(file)
        update(draftKey, { items: items().filter(item => item.id !== id) })
      },
      take() {
        const result = items()
        update(draftKey, empty)
        return result
      },
      restore: (files: DraftAttachment[]) => restoreAttachments(draftKey, files),
    }
  }, [draftKey])
  return { ...draft, ...actions }
}

export type Attachments = ReturnType<typeof useAttachments>

export function AttachmentTray({ items, error, onRemove }: Draft & { onRemove(id: string): void }) {
  const theme = useTheme()
  if (!items.length && !error) return null
  return (
    <View style={{ gap: 6, padding: 8 }}>
      {!!items.length && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {items.map(item => (
          <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`Remove ${item.name}`}
            onPress={() => onRemove(item.id)} style={{ height: 56, borderRadius: 12, overflow: "hidden", backgroundColor: theme.secondary }}>
            {item.mimeType.startsWith("image/") ? (
              <Image source={{ uri: item.uri }} style={{ width: 56, height: 56 }} />
            ) : (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 10, paddingRight: 26, flex: 1 }}>
                <FileTypeIcon path={item.name} size={20} />
                <Text numberOfLines={1} style={{ color: theme.foreground, maxWidth: 125 }}>{item.name}</Text>
              </View>
            )}
            <View style={{ position: "absolute", right: 3, top: 3, padding: 2, borderRadius: 12, backgroundColor: theme.foreground }}>
              <Icon icon={Cancel01Icon} size={14} color="background" />
            </View>
          </Pressable>
        ))}
      </ScrollView>}
      {!!error && <Text style={{ color: theme.destructive }}>{error}</Text>}
    </View>
  )
}
