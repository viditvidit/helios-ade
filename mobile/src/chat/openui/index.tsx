import { Renderer, type ActionEvent, type ParseResult } from "@openuidev/react-lang"
import { memo, type ReactNode, useCallback, useState } from "react"
import { Linking, Pressable, StyleSheet, Text, View } from "react-native"
import { useTheme } from "@/ui/theme"
import { mobileGenerativeUiLibrary } from "./library"
import { GenerativeUiSend } from "./parts"

export const openUiFenceLanguages = new Set(["openui-lang", "openui"])

function followUp(event: ActionEvent) {
  const values = event.formState && Object.keys(event.formState).length ? `\n\n${JSON.stringify(event.formState)}` : ""
  const context = event.params?.context === undefined ? "" : `\n\n${JSON.stringify(event.params.context)}`
  return `${event.humanFriendlyMessage}${values}${context}`.trim()
}

export const GenerativeUi = memo(function GenerativeUi({
  source,
  streaming,
  onSend,
  fallback,
}: {
  source: string
  streaming?: boolean
  onSend?: (message: string) => void
  fallback: ReactNode
}) {
  const theme = useTheme()
  const [parsed, setParsed] = useState<ParseResult | null>()
  const [showSource, setShowSource] = useState(false)

  const handleAction = useCallback((event: ActionEvent) => {
    if (event.type === "open_url" && typeof event.params?.url === "string" && /^https?:\/\//i.test(event.params.url)) {
      void Linking.openURL(event.params.url).catch(() => {})
      return
    }
    const message = followUp(event)
    if (event.type === "continue_conversation" && message) onSend?.(message)
  }, [onSend])

  const hasPartialErrors = Boolean(parsed?.root && !parsed.meta.incomplete && parsed.meta.errors.length > 0)

  return (
    <GenerativeUiSend.Provider value={onSend}>
      <View style={styles.wrap}>
        <Renderer
          response={source}
          library={mobileGenerativeUiLibrary}
          isStreaming={streaming}
          onAction={handleAction}
          onParseResult={setParsed}
        />
        {parsed !== undefined && !parsed?.root && fallback}
        {hasPartialErrors && (
          <View style={styles.errorWrap}>
            <Pressable onPress={() => setShowSource(current => !current)} style={({ pressed }) => pressed && styles.pressed}>
              <Text style={[styles.errorToggle, { color: theme.muted }]}>
                {showSource ? "Hide source" : "Some parts could not be shown · View source"}
              </Text>
            </Pressable>
            {showSource && fallback}
          </View>
        )}
      </View>
    </GenerativeUiSend.Provider>
  )
})

const styles = StyleSheet.create({
  wrap: { gap: 8, marginVertical: 2 },
  errorWrap: { gap: 6 },
  errorToggle: { fontSize: 12.5, lineHeight: 17 },
  pressed: { opacity: 0.65 },
})
