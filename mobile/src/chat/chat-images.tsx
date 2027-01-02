import { Cancel01Icon } from "@hugeicons/core-free-icons"
import type { ChatAttachment } from "@helios/shared/chatAttachments"
import type { ReplyMedia } from "@helios/shared/replyMedia"
import { memo, useState } from "react"
import { Image, type ImageSourcePropType, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { hub } from "@/hub"
import { Icon } from "@/ui/icon"
import { useTheme } from "@/ui/theme"

export type DisplayImage = {
  key: string
  source: ImageSourcePropType
  alt: string
  caption?: string
}

const directImageUrl = /^(?:data:image\/(?:png|jpe?g|gif|webp);base64,|https?:\/\/)/i
const imageExtension = /\.(?:png|jpe?g|gif|webp)$/i

export function resolveImageSource(uri: string, chatId?: string): ImageSourcePropType | undefined {
  const trimmed = uri.trim()
  if (!trimmed) return undefined
  if (directImageUrl.test(trimmed)) return { uri: trimmed }
  if (!chatId) return undefined
  const cleanPath = trimmed.replace(/^file:\/\//i, "")
  try {
    return hub.chatImageSource(chatId, decodeURIComponent(cleanPath))
  } catch {
    return hub.chatImageSource(chatId, cleanPath)
  }
}

/** Extracts user images from attachments, turn.images, and desktop/native `<image path="...">` prompt blocks. */
export function extractPromptImages(
  chatId: string | undefined,
  text: string,
  attachments?: ChatAttachment[],
  embedded?: string[],
): { body: string; images: DisplayImage[] } {
  const images: DisplayImage[] = []
  const seen = new Set<string>()
  const push = (key: string, source: ImageSourcePropType | undefined, alt: string) => {
    if (!source || seen.has(key)) return
    seen.add(key)
    images.push({ key, source, alt })
  }

  for (const file of attachments ?? []) {
    if (!file.mimeType.startsWith("image/")) continue
    push(`att:${file.hash}`, hub.artifactSource(file.hash), file.name)
  }

  const embeddedList = embedded ?? []
  const embeddedStart = images.length
  for (const [index, uri] of embeddedList.entries()) {
    push(`img:${index}:${uri.slice(0, 64)}`, resolveImageSource(uri, chatId), `Attached image ${index + 1}`)
  }

  let matchedEmbedded = 0
  const mentioned = new Set<string>()
  const register = (path: string, isImage: boolean) => {
    if (mentioned.has(path)) return ""
    mentioned.add(path)
    const name = path.split(/[\\/]/).at(-1) || path
    if (isImage) {
      if (matchedEmbedded < embeddedList.length && embeddedStart + matchedEmbedded < images.length) {
        images[embeddedStart + matchedEmbedded].alt = name
        matchedEmbedded++
      } else {
        push(`path:${path}`, resolveImageSource(path, chatId), name)
      }
      return ""
    }
    return name
  }

  const body = text.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~)/g).map((part, index) => {
    if (index % 2) return part
    const imagePaths = new Set([...part.matchAll(/<image\b[^>]*\bpath="([^"]+)"[^>]*>/g)].map(match => match[1]))
    const withFiles = part.replace(/(?:^|\n)# Files mentioned by the user:\s*\n([\s\S]*?)\n## My request:\s*\n/g, (block, files: string) => {
      const entries = [...files.matchAll(/^## .+?: (\/[^\n]+)(?:\nImage attachment: (true))?/gm)]
      if (!entries.length) return block
      const kept = entries.map(([, value, flag]) => {
        const path = value.trim()
        return register(path, Boolean(flag) || imagePaths.has(path) || imageExtension.test(path))
      }).filter(Boolean)
      return kept.length ? `\n${kept.join("\n\n")}\n\n` : "\n"
    })
    return withFiles
      .replace(/<image\b[^>]*\bpath="([^"]+)"[^>]*>[\s\S]*?<\/image>/g, (_block, path: string) => register(path, true))
      .replace(/<image\b[^>]*\bpath="([^"]+)"[^>]*\/>/g, (_block, path: string) => register(path, true))
  }).join("").trim()

  return { body, images }
}

export function buildReplyMediaImages(media?: ReplyMedia[]): DisplayImage[] {
  const out: DisplayImage[] = []
  for (const file of media ?? []) {
    if (!file.mimeType.startsWith("image/")) continue
    const source = hub.artifactSource(file.hash)
    if (source) out.push({ key: `media:${file.hash}`, source, alt: file.name, caption: file.caption })
  }
  return out
}

export const ChatImageCard = memo(function ChatImageCard({
  image,
  compact = false,
  prompt = false,
}: {
  image: DisplayImage
  compact?: boolean
  prompt?: boolean
}) {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const [expanded, setExpanded] = useState(false)
  const [failed, setFailed] = useState(false)

  if (failed) {
    return (
      <View style={[styles.fallback, { backgroundColor: theme.secondary, borderColor: theme.border }]}>
        <Text numberOfLines={1} style={[styles.fallbackText, { color: theme.muted }]}>
          Image unavailable: {image.alt}
        </Text>
      </View>
    )
  }

  return (
    <>
      <Pressable
        accessibilityRole="imagebutton"
        accessibilityLabel={`View image: ${image.alt}`}
        onPress={() => setExpanded(true)}
        style={({ pressed }) => [styles.thumbWrap, pressed && styles.pressed]}
      >
        <Image
          source={image.source}
          accessibilityLabel={image.alt}
          resizeMode={prompt ? "contain" : "cover"}
          onError={() => setFailed(true)}
          style={[
            prompt ? styles.thumbPrompt : compact ? styles.thumbCompact : styles.thumbWide,
            { backgroundColor: theme.secondary, borderColor: theme.border },
          ]}
        />
        {Boolean(image.caption) && (
          <Text numberOfLines={2} style={[styles.caption, { color: theme.muted }]}>{image.caption}</Text>
        )}
      </Pressable>

      <Modal visible={expanded} transparent animationType="fade" onRequestClose={() => setExpanded(false)}>
        <View style={styles.lightbox}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setExpanded(false)} accessibilityLabel="Close image" />
          <Image source={image.source} resizeMode="contain" style={styles.fullImage} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close image"
            onPress={() => setExpanded(false)}
            style={[styles.closeBtn, { top: Math.max(insets.top, 16) + 8 }]}
          >
            <Icon icon={Cancel01Icon} size={22} color="background" />
          </Pressable>
          {Boolean(image.caption || image.alt) && (
            <View style={[styles.lightboxFooter, { paddingBottom: Math.max(insets.bottom, 16) }]}>
              <Text style={styles.lightboxCaption}>{image.caption || image.alt}</Text>
            </View>
          )}
        </View>
      </Modal>
    </>
  )
})

export const ChatImageGallery = memo(function ChatImageGallery({
  images,
  align = "start",
}: {
  images: DisplayImage[]
  align?: "start" | "end"
}) {
  if (!images.length) return null
  if (align === "end") {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.promptImages}>
        {images.map(image => <ChatImageCard key={image.key} image={image} prompt />)}
      </ScrollView>
    )
  }
  return (
    <View style={styles.gallery}>
      {images.map(image => <ChatImageCard key={image.key} image={image} compact={images.length > 1} />)}
    </View>
  )
})

const styles = StyleSheet.create({
  gallery: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  promptImages: { flexGrow: 1, justifyContent: "flex-end", gap: 6 },
  thumbPrompt: { width: 78, height: 60, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth },
  thumbWrap: { gap: 4 },
  thumbCompact: { width: 132, height: 132, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth },
  thumbWide: { width: 260, height: 184, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth },
  caption: { fontSize: 12.5, lineHeight: 17, maxWidth: 260 },
  fallback: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth },
  fallbackText: { fontSize: 12.5, lineHeight: 17 },
  lightbox: { flex: 1, backgroundColor: "rgba(0,0,0,0.92)", alignItems: "center", justifyContent: "center" },
  fullImage: { width: "100%", height: "80%" },
  closeBtn: {
    position: "absolute",
    right: 16,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  lightboxFooter: { position: "absolute", left: 20, right: 20, bottom: 0, alignItems: "center" },
  lightboxCaption: { color: "#ededed", fontSize: 14, lineHeight: 20, textAlign: "center" },
  pressed: { opacity: 0.78 },
})
