import { ArrowLeft01Icon, Cancel01Icon, LaptopIcon, QrCodeScanIcon, Tick02Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react-native"
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from "expo-camera"
import * as Haptics from "expo-haptics"
import * as Linking from "expo-linking"
import { type ComponentRef, useRef, useState } from "react"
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
import { HeliosMark } from "@/ui/helios-mark"
import { useConnection } from "@/hub"
import { Icon } from "@/ui/icon"
import { useTheme } from "@/ui/theme"
import { useNearbyComputers } from "./nearby"
import { cancelPairing, errorMessage, isPairingLink, manualPairingLink, pairWithLink, useIncomingPairState } from "./pair-link"

type Mode = "welcome" | "scan" | "manual"

export function PairingScreen() {
  // As the first screen it sits inside the app's own side insets. As a sheet over saved chats it does not.
  const edges = useConnection().state === "unpaired" ? ["top", "bottom"] as const : undefined
  const theme = useTheme()
  const incoming = useIncomingPairState()
  const [permission, requestPermission] = useCameraPermissions()
  const [mode, setMode] = useState<Mode>("welcome")
  const [enterAddress, setEnterAddress] = useState(false)
  const [selected, setSelected] = useState<string>()
  const { computers, unavailable } = useNearbyComputers(mode === "manual" && !enterAddress && !incoming.match)
  const direct = enterAddress || unavailable
  const [address, setAddress] = useState("")
  const [code, setCode] = useState("")
  const codeField = useRef<ComponentRef<typeof TextInput>>(null)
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
      if (await pairWithLink(trimmed) && process.env.EXPO_OS === "ios") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
    } catch (err) {
      setLocalError(errorMessage(err, "Couldn’t pair with that computer."))
    } finally {
      submittingRef.current = false
      setLocalBusy(false)
    }
  }

  function openManual() {
    clearErrors()
    setEnterAddress(false)
    setSelected(undefined)
    setAddress("")
    setCode("")
    setMode("manual")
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

  if (incoming.match) {
    return <MatchNumber {...incoming.match} edges={edges} onCancel={() => { cancelPairing(); setMode("welcome") }} />
  }

  if (mode === "scan") {
    const granted = Boolean(permission?.granted)
    if (!granted) {
      const canAsk = permission?.canAskAgain !== false
      return (
        <SafeAreaView edges={edges} style={[styles.screen, { backgroundColor: theme.background }]}>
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
                  ? "Allow camera access to scan the QR code, or enter the code manually."
                  : "Enable camera access in Settings, or enter the code manually."}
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
              onPress={openManual}
              style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
            >
              <Text style={[styles.secondaryLabel, { color: theme.muted }]}>Enter code</Text>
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
              onPress={openManual}
              style={({ pressed }) => [styles.scannerPaste, (pressed || busy) && styles.pressed]}
            >
              <Text style={styles.scannerPasteLabel}>Enter code</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      </View>
    )
  }

  if (mode === "manual") {
    const destination = direct ? address.trim() : computers.find(item => item.address === selected)?.address
    const pasted = direct && address.trim().startsWith("helios:")
    const canSubmit = !busy && !!destination && (pasted || code.length === 8)
    function submit() {
      if (!canSubmit || !destination) return
      try {
        void submitLink(pasted ? destination : manualPairingLink(destination, code))
      } catch (err) {
        setLocalError(errorMessage(err, "Check the address and code."))
      }
    }
    const inputStyle = [styles.input, { color: theme.foreground, backgroundColor: theme.secondary, borderColor: theme.muted }]
    return (
      <SafeAreaView edges={edges} style={[styles.screen, { backgroundColor: theme.background }]}>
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
              Enter code
            </Text>
            <Text style={{ color: theme.muted, fontSize: 16, lineHeight: 22 }}>
              {unavailable && "Nearby search is unavailable. "}
              {direct ? "Enter the address and eight-digit code shown on your computer, or paste a pairing link." : "Choose your computer and enter the eight digits shown beside its QR code."}
            </Text>
            {direct ? <TextInput
              accessibilityLabel="IP address and port or pairing link"
              value={address}
              onChangeText={value => { setAddress(value); if (error) clearErrors() }}
              placeholder="192.168.1.10:1423"
              placeholderTextColor={theme.muted}
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType={Platform.OS === "ios" ? "numbers-and-punctuation" : "default"}
              returnKeyType={pasted ? "go" : "next"}
              editable={!busy}
              onSubmitEditing={() => pasted ? submit() : codeField.current?.focus()}
              selectionColor={theme.mark}
              style={inputStyle}
            /> : (
              <View style={{ gap: 8 }}>
                {computers.map(item => (
                  <Pressable key={item.address} accessibilityRole="radio" accessibilityState={{ checked: item.address === selected }}
                    disabled={busy} onPress={() => { clearErrors(); setSelected(item.address); codeField.current?.focus() }}
                    style={({ pressed }) => [styles.computer, { backgroundColor: theme.secondary }, pressed && styles.pressed]}>
                    <Icon icon={LaptopIcon} />
                    <View style={styles.flex}>
                      <Text style={{ fontSize: 16, fontWeight: "600", color: theme.foreground }}>{item.name}</Text>
                      <Text style={{ fontSize: 14, color: theme.muted }}>{item.address}</Text>
                    </View>
                    {item.address === selected && <Icon icon={Tick02Icon} />}
                  </Pressable>
                ))}
                {!computers.length && <Text style={{ fontSize: 15, lineHeight: 21, color: theme.muted }}>
                  Looking for computers on this Wi-Fi… Open Settings → Devices → Connect phone on your Mac.
                </Text>}
              </View>
            )}
            {!pasted && <TextInput
              ref={codeField}
              accessibilityLabel="Eight-digit pairing code"
              value={code}
              onChangeText={value => { setCode(value.replace(/\D/g, "").slice(0, 8)); if (error) clearErrors() }}
              placeholder="8-digit code"
              textContentType="oneTimeCode"
              placeholderTextColor={theme.muted}
              keyboardType="number-pad"
              editable={!busy}
              onSubmitEditing={submit}
              selectionColor={theme.mark}
              style={[inputStyle, styles.code]}
            />}
            {!unavailable && (
              <Pressable accessibilityRole="button" disabled={busy} style={styles.secondaryButton}
                onPress={() => { clearErrors(); setSelected(undefined); setAddress(""); setEnterAddress(!direct) }}>
                <Text style={[styles.secondaryLabel, { color: theme.foreground }]}>{direct ? "Find nearby computers" : "Enter address"}</Text>
              </Pressable>
            )}
            {error && (
              <Text accessibilityRole="alert" style={[styles.errorText, { color: theme.destructive }]}>
                {error}
              </Text>
            )}
          </ScrollView>

          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={busy ? "Pairing…" : "Pair"}
              accessibilityState={{ disabled: !canSubmit, busy }}
              disabled={!canSubmit}
              onPress={submit}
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
    <SafeAreaView edges={edges} style={[styles.screen, { backgroundColor: theme.background }]}>
      <ScrollView contentContainerStyle={styles.centeredScroll} keyboardShouldPersistTaps="handled">
        <View style={styles.centerBlock}>
          <HeliosMark size={48} working={busy} />
          <Text accessibilityRole="header" style={[styles.title, { color: theme.foreground }]}>Helios</Text>
          <Text style={[styles.subtitle, { color: theme.muted }]}>
            On your computer, open Settings → Devices and choose Connect phone.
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
          onPress={openManual}
          style={({ pressed }) => [styles.secondaryButton, (pressed || busy) && styles.pressed]}
        >
          <Text style={[styles.secondaryLabel, { color: theme.muted }]}>Enter code</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  )
}

/** The computer offers three numbers. Picking this one there finishes pairing. */
function MatchNumber({ number, name, edges, onCancel }: { number: number; name: string; edges?: readonly ["top", "bottom"]; onCancel: () => void }) {
  const theme = useTheme()
  return (
    <SafeAreaView edges={edges} style={[styles.screen, { backgroundColor: theme.background }]}>
      <ScrollView contentContainerStyle={styles.centeredScroll}>
        <View style={styles.centerBlock}>
          <Text accessibilityRole="header" style={[styles.heading, styles.centeredText, { color: theme.foreground }]}>Pick this number on {name}</Text>
          <Text accessibilityLiveRegion="polite" accessibilityLabel={`Number ${number}`} maxFontSizeMultiplier={1.3} style={[styles.matchNumber, { color: theme.foreground }]}>{number}</Text>
          <View style={styles.busyRow}>
            <ActivityIndicator color={theme.muted} />
            <Text style={[styles.busyText, { color: theme.muted }]}>Waiting for your computer…</Text>
          </View>
        </View>
      </ScrollView>
      <View style={styles.actions}>
        <Pressable accessibilityRole="button" onPress={onCancel} style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}>
          <Text style={[styles.secondaryLabel, { color: theme.muted }]}>Cancel</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  centeredText: { textAlign: "center" },
  matchNumber: { fontSize: 112, lineHeight: 128, fontWeight: "700", letterSpacing: -4, fontVariant: ["tabular-nums"], paddingVertical: 12 },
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
  computer: { flexDirection: "row", gap: 12, alignItems: "center", borderRadius: 14, padding: 14 },
  code: { textAlign: "center", fontSize: 22, lineHeight: 28, letterSpacing: 2, fontVariant: ["tabular-nums"] },
  input: {
    fontSize: 16,
    lineHeight: 22,
    minHeight: 50,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  actions: { width: "100%", maxWidth: 480, alignSelf: "center", paddingHorizontal: 24, paddingBottom: 16, paddingTop: 8, gap: 8 },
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
