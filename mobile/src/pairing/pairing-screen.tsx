import { ArrowLeft01Icon, Cancel01Icon, QrCodeScanIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react-native"
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from "expo-camera"
import * as Haptics from "expo-haptics"
import * as Linking from "expo-linking"
import { useRef, useState } from "react"
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import { hub } from "@/hub"
import { HeliosMark } from "@/ui/helios-mark"
import { Icon } from "@/ui/icon"
import { useTheme } from "@/ui/theme"
import { errorMessage, isPairingLink, useIncomingPairState } from "./pair-link"

type Mode = "welcome" | "scan" | "paste"

export function PairingScreen() {
  const theme = useTheme()
  const incoming = useIncomingPairState()
  const [permission, requestPermission] = useCameraPermissions()
  const [mode, setMode] = useState<Mode>("welcome")
  const [link, setLink] = useState("")
  const [localBusy, setLocalBusy] = useState(false)
  const [localError, setLocalError] = useState<string | undefined>()
  const submittingRef = useRef(false)
  const scanLockedRef = useRef(false)

  const busy = localBusy || incoming.busy
  const error = localError ?? incoming.error

  function clearErrors() {
    setLocalError(undefined)
    incoming.clearError()
  }

  async function submitLink(raw: string) {
    const trimmed = raw.trim()
    if (!trimmed || submittingRef.current) return
    if (!isPairingLink(trimmed)) {
      setLocalError("That doesn’t look like a Helios pairing link.")
      return
    }
    submittingRef.current = true
    setLocalBusy(true)
    clearErrors()
    try {
      await hub.pair(trimmed)
      if (process.env.EXPO_OS === "ios") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
    } catch (err) {
      setLocalError(errorMessage(err, "Couldn’t pair with that computer."))
    } finally {
      submittingRef.current = false
      setLocalBusy(false)
    }
  }

  async function openScanner() {
    clearErrors()
    scanLockedRef.current = false
    if (!permission?.granted && permission?.canAskAgain !== false) {
      await requestPermission().catch(() => {})
    }
    setMode("scan")
  }

  function handleBarcodeScanned(result: BarcodeScanningResult) {
    if (scanLockedRef.current || submittingRef.current) return
    scanLockedRef.current = true
    if (process.env.EXPO_OS === "ios") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
    void submitLink(result.data)
  }

  if (mode === "scan") {
    const granted = Boolean(permission?.granted)
    if (!granted) {
      const canAsk = permission?.canAskAgain !== false
      return (
        <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]}>
          <View style={styles.topBar}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              onPress={() => { clearErrors(); setMode("welcome") }}
              style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
            >
              <Icon icon={ArrowLeft01Icon} size={22} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.centeredScroll} keyboardShouldPersistTaps="handled">
            <View style={styles.centerBlock}>
              <Text accessibilityRole="header" style={[styles.heading, { color: theme.foreground }]}>
                Camera access is off
              </Text>
              <Text style={[styles.subtitle, { color: theme.muted }]}>
                {canAsk
                  ? "Allow camera access to scan the QR code, or paste the pairing link instead."
                  : "Enable camera access in Settings, or paste the pairing link instead."}
              </Text>
            </View>
          </ScrollView>
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                if (canAsk) void requestPermission().catch(() => {})
                else void Linking.openSettings().catch(() => {})
              }}
              style={({ pressed }) => [styles.primaryButton, { backgroundColor: theme.foreground }, pressed && styles.pressed]}
            >
              <Text style={[styles.primaryLabel, { color: theme.background }]}>
                {canAsk ? "Allow camera" : "Open Settings"}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => { clearErrors(); setMode("paste") }}
              style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
            >
              <Text style={[styles.secondaryLabel, { color: theme.muted }]}>Paste pairing link</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      )
    }

    return (
      <View style={styles.scannerRoot}>
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
          onBarcodeScanned={handleBarcodeScanned}
        />
        <SafeAreaView style={styles.scannerOverlay} pointerEvents="box-none">
          <View style={styles.scannerTop}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close scanner"
              onPress={() => { clearErrors(); setMode("welcome") }}
              style={({ pressed }) => [styles.scannerClose, pressed && styles.pressed]}
            >
              <HugeiconsIcon icon={Cancel01Icon} size={20} color="#ffffff" strokeWidth={1.7} />
            </Pressable>
          </View>

          <View style={styles.viewfinderWrap} pointerEvents="none">
            <View style={styles.viewfinder} />
          </View>

          <View style={styles.scannerBottom}>
            {busy && (
              <View style={styles.scannerCard}>
                <ActivityIndicator color="#ffffff" />
                <Text style={styles.scannerCardText}>Pairing…</Text>
              </View>
            )}
            {!busy && error && (
              <View style={styles.scannerErrorCard} accessibilityRole="alert">
                <Text style={styles.scannerErrorText}>{error}</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    clearErrors()
                    scanLockedRef.current = false
                  }}
                  style={({ pressed }) => [styles.scanAgainButton, pressed && styles.pressed]}
                >
                  <Text style={styles.scanAgainLabel}>Scan again</Text>
                </Pressable>
              </View>
            )}
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() => { clearErrors(); setMode("paste") }}
              style={({ pressed }) => [styles.scannerPaste, (pressed || busy) && styles.pressed]}
            >
              <Text style={styles.scannerPasteLabel}>Paste pairing link</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      </View>
    )
  }

  if (mode === "paste") {
    const canSubmit = !busy && link.trim().length > 0
    return (
      <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]}>
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <View style={styles.topBar}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              disabled={busy}
              onPress={() => { clearErrors(); setMode("welcome") }}
              style={({ pressed }) => [styles.iconButton, (pressed || busy) && styles.pressed]}
            >
              <Icon icon={ArrowLeft01Icon} size={22} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.pasteContent} keyboardShouldPersistTaps="handled">
            <Text accessibilityRole="header" style={[styles.heading, { color: theme.foreground }]}>
              Paste pairing link
            </Text>
            <TextInput
              value={link}
              onChangeText={value => {
                setLink(value)
                if (error) clearErrors()
              }}
              placeholder="helios://pair?…"
              placeholderTextColor={theme.muted}
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              returnKeyType="go"
              editable={!busy}
              onSubmitEditing={() => { void submitLink(link) }}
              accessibilityLabel="Pairing link"
              selectionColor={theme.mark}
              multiline
              style={[styles.input, { color: theme.foreground, backgroundColor: theme.secondary, borderColor: theme.border }]}
            />
            {error && (
              <Text accessibilityRole="alert" style={[styles.errorText, { color: theme.destructive }]}>
                {error}
              </Text>
            )}
          </ScrollView>

          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: !canSubmit, busy }}
              disabled={!canSubmit}
              onPress={() => { void submitLink(link) }}
              style={({ pressed }) => [
                styles.primaryButton,
                { backgroundColor: theme.foreground, opacity: canSubmit ? (pressed ? 0.75 : 1) : 0.3 },
              ]}
            >
              {busy
                ? <ActivityIndicator color={theme.background} />
                : <Text style={[styles.primaryLabel, { color: theme.background }]}>Pair</Text>}
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]}>
      <ScrollView contentContainerStyle={styles.centeredScroll} keyboardShouldPersistTaps="handled">
        <View style={styles.centerBlock}>
          <HeliosMark size={48} />
          <Text accessibilityRole="header" style={[styles.title, { color: theme.foreground }]}>Helios</Text>
          <Text style={[styles.subtitle, { color: theme.muted }]}>
            Scan the code on your computer to connect.
          </Text>
          {busy && (
            <View style={styles.busyRow}>
              <ActivityIndicator color={theme.muted} />
              <Text style={[styles.busyText, { color: theme.muted }]}>Pairing…</Text>
            </View>
          )}
          {!busy && error && (
            <Text accessibilityRole="alert" style={[styles.errorCentered, { color: theme.destructive }]}>
              {error}
            </Text>
          )}
        </View>
      </ScrollView>

      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: busy, busy }}
          disabled={busy}
          onPress={() => { void openScanner() }}
          style={({ pressed }) => [
            styles.primaryButton,
            { backgroundColor: theme.foreground, opacity: busy ? 0.45 : pressed ? 0.75 : 1 },
          ]}
        >
          <Icon icon={QrCodeScanIcon} size={20} color="background" />
          <Text style={[styles.primaryLabel, { color: theme.background }]}>Scan QR code</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          onPress={() => { clearErrors(); setMode("paste") }}
          style={({ pressed }) => [styles.secondaryButton, (pressed || busy) && styles.pressed]}
        >
          <Text style={[styles.secondaryLabel, { color: theme.muted }]}>Paste pairing link</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  topBar: { paddingHorizontal: 12, paddingTop: 4, flexDirection: "row", alignItems: "center" },
  iconButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  centeredScroll: { flexGrow: 1, justifyContent: "center", paddingHorizontal: 32 },
  centerBlock: { alignItems: "center", gap: 14 },
  title: { fontSize: 30, fontWeight: "700", letterSpacing: -0.5 },
  heading: { fontSize: 24, fontWeight: "600", letterSpacing: -0.3 },
  subtitle: { fontSize: 16, lineHeight: 23, textAlign: "center", maxWidth: 280 },
  busyRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingTop: 12 },
  busyText: { fontSize: 15 },
  errorCentered: { fontSize: 14, lineHeight: 20, textAlign: "center", paddingTop: 8, maxWidth: 300 },
  errorText: { fontSize: 14, lineHeight: 20 },
  pasteContent: { paddingHorizontal: 24, paddingTop: 20, gap: 16 },
  input: {
    fontSize: 15,
    lineHeight: 22,
    minHeight: 88,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 12,
    textAlignVertical: "top",
  },
  actions: { paddingHorizontal: 24, paddingBottom: 16, paddingTop: 8, gap: 8 },
  primaryButton: {
    minHeight: 52,
    borderRadius: 16,
    borderCurve: "continuous",
    paddingHorizontal: 20,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  primaryLabel: { fontSize: 17, fontWeight: "600" },
  secondaryButton: {
    minHeight: 44,
    paddingHorizontal: 16,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryLabel: { fontSize: 16 },
  pressed: { opacity: 0.6 },
  scannerRoot: { flex: 1, backgroundColor: "#000000" },
  scannerOverlay: { flex: 1, justifyContent: "space-between" },
  scannerTop: { paddingHorizontal: 16, paddingTop: 8, flexDirection: "row" },
  scannerClose: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(0, 0, 0, 0.55)",
    alignItems: "center",
    justifyContent: "center",
  },
  viewfinderWrap: { alignItems: "center", justifyContent: "center" },
  viewfinder: {
    width: 240,
    height: 240,
    borderRadius: 24,
    borderCurve: "continuous",
    borderWidth: 2,
    borderColor: "rgba(255, 255, 255, 0.72)",
  },
  scannerBottom: { paddingHorizontal: 24, paddingBottom: 20, alignItems: "center", gap: 12 },
  scannerCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "rgba(0, 0, 0, 0.72)",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 14,
  },
  scannerCardText: { color: "#ffffff", fontSize: 15 },
  scannerErrorCard: {
    backgroundColor: "rgba(0, 0, 0, 0.8)",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 16,
    alignItems: "center",
    gap: 10,
    maxWidth: 320,
  },
  scannerErrorText: { color: "#ffa0a0", fontSize: 14, lineHeight: 20, textAlign: "center" },
  scanAgainButton: {
    minHeight: 36,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: "rgba(255, 255, 255, 0.16)",
  },
  scanAgainLabel: { color: "#ffffff", fontSize: 14, fontWeight: "600" },
  scannerPaste: {
    minHeight: 44,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 22,
    backgroundColor: "rgba(0, 0, 0, 0.55)",
    justifyContent: "center",
  },
  scannerPasteLabel: { color: "#ffffff", fontSize: 15, fontWeight: "500" },
})
