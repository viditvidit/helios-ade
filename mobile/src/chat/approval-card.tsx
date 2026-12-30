import {
  AlertCircleIcon,
  ArrowDown01Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons"
import { acpPermissionSummary, approvalFields, isAcpPermission } from "@helios/shared/approvalDetails"
import {
  codexAsyncUserInputRequest,
  codexPermissionRequest,
  cursorPlanRequest,
  participantDisplayLabel,
  type Approval,
  type ApprovalAnswer,
} from "@helios/shared/runtime"
import * as Haptics from "expo-haptics"
import { memo, useRef, useState } from "react"
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native"
import { errorMessage } from "@/pairing/pair-link"
import { Icon } from "@/ui/icon"
import { useTheme } from "@/ui/theme"
import { Markdown, monoFont } from "./markdown"

type Question = NonNullable<Approval["questions"]>[number]
type QuestionDraft = { choices: number[]; text: string }
type ApprovalCardProps = {
  approval: Approval
  live: boolean
  onAnswer: (answer: ApprovalAnswer) => Promise<void>
}

const emptyDraft: QuestionDraft = { choices: [], text: "" }
const declinePattern = /\b(decline|deny|reject|cancel|dismiss)\b/i

function usesTextAnswer(question: Question, acp: boolean) {
  return acp ? !question.options?.some(option => option.id !== undefined) : !question.options?.length
}

function useApprovalSubmit(approvalId: string, live: boolean, onAnswer: (answer: ApprovalAnswer) => Promise<void>) {
  const [pending, setPending] = useState<{ id: string; key: string } | null>(null)
  const [errorState, setErrorState] = useState<{ id: string; message: string } | null>(null)
  const busyRef = useRef(false)

  const pendingKey = pending?.id === approvalId ? pending.key : undefined
  const busy = pendingKey !== undefined
  const error = errorState?.id === approvalId ? errorState.message : undefined

  function submit(key: string, payload: ApprovalAnswer) {
    if (!live || busyRef.current) return
    busyRef.current = true
    setPending({ id: approvalId, key })
    setErrorState(null)
    if (process.env.EXPO_OS === "ios") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
    void onAnswer(payload).catch(err => {
      setErrorState({ id: approvalId, message: errorMessage(err, "Couldn’t send response.") })
    }).finally(() => {
      busyRef.current = false
      setPending(current => current?.id === approvalId ? null : current)
    })
  }

  return { busy, pendingKey, error, submit }
}

export const ApprovalCard = memo(function ApprovalCard({ approval, live, onAnswer }: ApprovalCardProps) {
  if (approval.questions?.length) {
    return <QuestionApprovalCard approval={approval} questions={approval.questions} live={live} onAnswer={onAnswer} />
  }
  if (approval.method === cursorPlanRequest) {
    return <PlanApprovalCard approval={approval} live={live} onAnswer={onAnswer} />
  }
  return <PermissionApprovalCard approval={approval} live={live} onAnswer={onAnswer} />
})

function ActionButton({
  label,
  hint,
  primary,
  disabled,
  loading,
  onPress,
}: {
  label: string
  hint?: string
  primary?: boolean
  disabled?: boolean
  loading?: boolean
  onPress: () => void
}) {
  const theme = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled, busy: loading }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.optionButton,
        {
          backgroundColor: primary ? theme.foreground : theme.secondary,
          opacity: disabled ? 0.35 : pressed ? 0.72 : 1,
        },
      ]}
    >
      {loading
        ? <ActivityIndicator size="small" color={primary ? theme.background : theme.foreground} style={styles.spinner} />
        : <Text style={[styles.optionLabel, { color: primary ? theme.background : theme.foreground }]}>{label}</Text>}
    </Pressable>
  )
}

function ApprovalFooterNote({ live, error }: { live: boolean; error?: string }) {
  const theme = useTheme()
  if (error) {
    return (
      <Text accessibilityRole="alert" style={[styles.errorText, { color: theme.destructive }]}>
        {error}
      </Text>
    )
  }
  if (!live) {
    return <Text style={[styles.offlineNote, { color: theme.muted }]}>Connect to respond</Text>
  }
  return null
}

function PlanApprovalCard({ approval, live, onAnswer }: ApprovalCardProps) {
  const theme = useTheme()
  const { busy, pendingKey, error, submit } = useApprovalSubmit(approval.id, live, onAnswer)
  const agent = approval.participantName || approval.providerKind
    ? participantDisplayLabel(approval.participantName, approval.providerKind)
    : undefined
  const planText = approval.details.trim()
  const options = approval.options ?? [
    { id: "cancel", label: "Cancel" },
    { id: "decline", label: "Decline" },
    { id: "accept", label: "Approve plan" },
  ]

  return (
    <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
      <View style={styles.header}>
        <Icon icon={AlertCircleIcon} size={18} color="attention" />
        <View style={styles.headerText}>
          <Text style={[styles.title, { color: theme.foreground }]}>Approve plan?</Text>
          {agent && <Text style={[styles.agent, { color: theme.muted }]}>{agent}</Text>}
        </View>
      </View>

      {planText.length > 0 && (
        <ScrollView
          nestedScrollEnabled
          style={[styles.planScroll, { backgroundColor: theme.secondary }]}
          contentContainerStyle={styles.planContent}
        >
          <Markdown text={planText} />
        </ScrollView>
      )}

      <View style={styles.optionsRow}>
        {options.map(option => {
          const primary = option.id === "accept"
          return (
            <ActionButton
              key={option.id}
              label={option.label}
              primary={primary}
              disabled={!live || busy}
              loading={pendingKey === option.id}
              hint={!live ? "Requires a live connection" : undefined}
              onPress={() => submit(option.id, { id: approval.id, decision: option.id })}
            />
          )
        })}
      </View>
      <ApprovalFooterNote live={live} error={error} />
    </View>
  )
}

function PermissionApprovalCard({ approval, live, onAnswer }: ApprovalCardProps) {
  const theme = useTheme()
  const { busy, pendingKey, error, submit } = useApprovalSubmit(approval.id, live, onAnswer)
  const [detailsState, setDetailsState] = useState<{ id: string; open: boolean } | null>(null)

  const fields = approvalFields(approval.details)
  const hasParsedFields = Object.keys(fields).length > 0
  const acpCard = Boolean(approval.providerKind && approval.providerKind !== "codex" && approval.method !== "helios/projectCommand")
  const acpSummary = acpCard && isAcpPermission(approval) ? acpPermissionSummary(approval, fields) : undefined

  const execution = acpSummary?.execution || approval.method === "item/commandExecution/requestApproval"
  const edit = acpSummary?.edit || approval.method === "item/fileChange/requestApproval"
  const scoped = approval.method === codexPermissionRequest
  const app = approval.method === "helios/projectCommand" && typeof fields.app === "string" ? fields.app : undefined
  const delegation = approval.method === "helios/projectCommand" && fields.delegation === true
  const computer = typeof fields.computer === "string" ? fields.computer : undefined

  const rawTrimmed = approval.details.trim()
  const parsedCommand = acpSummary ? acpSummary.command : typeof fields.command === "string" ? fields.command : undefined
  // Sample or plain-string command approvals pass the raw command directly in `details`.
  const command = parsedCommand ?? (execution && !hasParsedFields && rawTrimmed ? rawTrimmed : undefined)
  const action = acpSummary?.action
  const reason = typeof fields.reason === "string" && fields.reason.trim() ? fields.reason.trim() : undefined
  const location = acpSummary?.cwd ?? (typeof fields.cwd === "string" ? fields.cwd : typeof fields.grantRoot === "string" ? fields.grantRoot : undefined)
  const locationLabel = typeof fields.grantRoot === "string" ? "Write access" : "Working directory"
  const paths = acpSummary?.paths ?? []
  const access = scoped ? fields.permissions : fields.additionalPermissions
  const extraJson = (app || delegation)
    ? { label: delegation ? "Task" : "Arguments", value: JSON.stringify(fields.arguments ?? {}, null, 2) }
    : access
      ? { label: "Requested access", value: JSON.stringify(access, (_key, value) => value ?? undefined, 2) }
      : undefined

  const title = acpCard
    ? (execution ? "Run this command?" : edit ? "Allow file changes?" : "Allow this action?")
    : scoped
      ? "Grant access for this turn?"
      : delegation
        ? "Delegate this task?"
        : app
          ? `Allow this ${app} action?`
          : computer
            ? `Run this command on ${computer}?`
            : execution
              ? "Run this command?"
              : edit
                ? "Allow file changes?"
                : "Allow this action?"

  const agent = approval.participantName || approval.providerKind
    ? participantDisplayLabel(approval.participantName, approval.providerKind)
    : undefined

  const hasStructuredSummary = Boolean(command || action || reason || location || paths.length || extraJson)
  const defaultShowDetails = !hasStructuredSummary && rawTrimmed.length > 0
  const detailsOpen = detailsState?.id === approval.id ? detailsState.open : defaultShowDetails

  const rawOptions = approval.options
    ? (acpCard && !approval.options.some(option => option.id === "cancel")
        ? [{ id: "cancel", label: "Cancel" }, ...approval.options]
        : approval.options)
    : [
        { id: "cancel", label: "Cancel" },
        { id: "decline", label: "Decline" },
        { id: "accept", label: scoped ? "Allow for this turn" : "Allow once" },
      ]

  const primaryId = rawOptions.find(option => !declinePattern.test(`${option.id} ${option.label}`))?.id

  return (
    <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
      <View style={styles.header}>
        <Icon icon={AlertCircleIcon} size={18} color="attention" />
        <View style={styles.headerText}>
          <Text style={[styles.title, { color: theme.foreground }]}>{title}</Text>
          {agent && <Text style={[styles.agent, { color: theme.muted }]}>{agent}</Text>}
        </View>
      </View>

      {action && <Text selectable style={[styles.bodyText, { color: theme.foreground }]}>{action}</Text>}
      {reason && <Text selectable style={[styles.mutedText, { color: theme.muted }]}>{reason}</Text>}

      {command && (
        <View style={[styles.codeWell, { backgroundColor: theme.secondary }]}>
          <Text selectable accessibilityLabel="Requested command" style={[styles.codeText, { color: theme.foreground }]}>
            {command}
          </Text>
        </View>
      )}

      {extraJson && (
        <View style={styles.subBlock}>
          <Text style={[styles.subLabel, { color: theme.muted }]}>{extraJson.label}</Text>
          <View style={[styles.codeWell, { backgroundColor: theme.secondary }]}>
            <Text selectable style={[styles.codeText, { color: theme.foreground }]}>{extraJson.value}</Text>
          </View>
        </View>
      )}

      {location && (
        <Text selectable style={[styles.metaLine, { color: theme.muted }]}>
          {locationLabel}: {location}
        </Text>
      )}

      {paths.length > 0 && (
        <View style={styles.subBlock}>
          {paths.map(path => (
            <Text key={path} selectable style={[styles.metaLine, { color: theme.muted }]}>
              {path}
            </Text>
          ))}
        </View>
      )}

      {rawTrimmed.length > 0 && rawTrimmed !== command && (
        <View style={styles.detailsWrap}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: detailsOpen }}
            onPress={() => setDetailsState({ id: approval.id, open: !detailsOpen })}
            style={({ pressed }) => [styles.detailsToggle, pressed && styles.pressed]}
          >
            <Text style={[styles.detailsToggleText, { color: theme.muted }]}>Details</Text>
            <Icon icon={detailsOpen ? ArrowDown01Icon : ArrowRight01Icon} size={14} color="muted" />
          </Pressable>
          {detailsOpen && (
            <View style={[styles.codeWell, { backgroundColor: theme.secondary }]}>
              <Text selectable style={[styles.codeText, { color: theme.muted }]}>{rawTrimmed}</Text>
            </View>
          )}
        </View>
      )}

      <View style={styles.optionsRow}>
        {rawOptions.map(option => {
          const prefixLabel = option.label.startsWith("Always allow prefix ")
          const displayLabel = prefixLabel ? "Always allow" : option.label
          const primary = option.id === primaryId
          return (
            <ActionButton
              key={option.id}
              label={displayLabel}
              hint={!live ? "Requires a live connection" : prefixLabel ? option.label : undefined}
              primary={primary}
              disabled={!live || busy}
              loading={pendingKey === option.id}
              onPress={() => submit(option.id, { id: approval.id, decision: option.id })}
            />
          )
        })}
      </View>
      <ApprovalFooterNote live={live} error={error} />
    </View>
  )
}

function QuestionApprovalCard({ approval, questions, live, onAnswer }: ApprovalCardProps & { questions: Question[] }) {
  const theme = useTheme()
  const { busy, pendingKey, error, submit } = useApprovalSubmit(approval.id, live, onAnswer)

  // Scope draft state to approval.id so FlashList recycling or a new approval starts fresh.
  const [draftState, setDraftState] = useState<{ id: string; index: number; answers: Record<number, QuestionDraft> }>({
    id: approval.id,
    index: 0,
    answers: {},
  })
  const current = draftState.id === approval.id
    ? draftState
    : { id: approval.id, index: 0, answers: {} as Record<number, QuestionDraft> }

  const acp = Boolean(approval.providerKind)
  const dismissible = approval.method === codexAsyncUserInputRequest
  const index = Math.min(current.index, questions.length - 1)
  const question = questions[index]
  const answerDraft = current.answers[index] ?? emptyDraft
  const options = question.options ?? []
  const textAnswer = usesTextAnswer(question, acp)
  const hasOther = (!acp || Boolean(question.allowsOther)) && options.length > 0
  const choices = hasOther ? [...options, { label: "Something else" }] : options
  const custom = hasOther && answerDraft.choices.includes(options.length)
  const multiple = !textAnswer && Boolean(question.multiple)

  const values = questions.map((item, position) => {
    const entry = current.answers[position] ?? emptyDraft
    const trimmed = entry.text.trim()
    if (usesTextAnswer(item, acp) || (!acp && entry.choices.includes(item.options?.length ?? 0))) {
      return trimmed ? [entry.text] : []
    }
    const picks = entry.choices.flatMap(choice => {
      const option = item.options?.[choice]
      return option ? [acp ? option.id ?? option.label : option.label] : []
    })
    return item.allowsOther && entry.choices.includes(item.options?.length ?? 0) && trimmed
      ? [...picks, trimmed]
      : picks
  })

  const unanswered = values.findIndex(value => value.length === 0)
  const ready = unanswered === -1
  const currentAnswered = Boolean(values[index]?.length)
  const canAdvance = !ready && currentAnswered
  const actionLabel = questions.length === 1 ? "Send answer" : ready ? "Send answers" : "Continue"
  const agent = approval.participantName || approval.providerKind
    ? participantDisplayLabel(approval.participantName, approval.providerKind)
    : undefined

  function setIndex(nextIndex: number) {
    if (nextIndex < 0 || nextIndex >= questions.length) return
    setDraftState({ ...current, index: nextIndex })
  }

  function updateAnswer(changes: Partial<QuestionDraft>) {
    setDraftState({
      ...current,
      answers: { ...current.answers, [index]: { ...answerDraft, ...changes } },
    })
  }

  function toggleChoice(position: number, value: string) {
    if (busy) return
    if (textAnswer) {
      updateAnswer({ text: value })
      return
    }
    if (!multiple) {
      updateAnswer({ choices: [position] })
      return
    }
    const exists = answerDraft.choices.includes(position)
    updateAnswer({
      choices: exists
        ? answerDraft.choices.filter(choice => choice !== position)
        : [...answerDraft.choices, position],
    })
  }

  function handlePrimary() {
    if (!ready) {
      if (canAdvance) setIndex(unanswered)
      return
    }
    submit("submit", {
      id: approval.id,
      answers: Object.fromEntries(questions.map((item, position) => [item.id, { answers: values[position] }])),
    })
  }

  const primaryDisabled = ready ? (!live || busy) : (!canAdvance || busy)

  return (
    <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
      <View style={styles.questionHeader}>
        <View style={styles.headerText}>
          {agent && <Text style={[styles.agent, { color: theme.muted }]}>{agent}</Text>}
          {questions.length > 1 && (
            <Text
              accessibilityLabel={`Question ${index + 1} of ${questions.length}`}
              style={[styles.pageCount, { color: theme.muted }]}
            >
              {index + 1} of {questions.length}
            </Text>
          )}
        </View>
        {questions.length > 1 && (
          <View style={styles.pagerButtons}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Previous question"
              accessibilityState={{ disabled: index === 0 }}
              disabled={index === 0}
              onPress={() => setIndex(index - 1)}
              style={({ pressed }) => [styles.pagerButton, { opacity: index === 0 ? 0.3 : pressed ? 0.6 : 1 }]}
            >
              <Icon icon={ArrowLeft01Icon} size={18} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Next question"
              accessibilityState={{ disabled: index + 1 >= questions.length }}
              disabled={index + 1 >= questions.length}
              onPress={() => setIndex(index + 1)}
              style={({ pressed }) => [styles.pagerButton, { opacity: index + 1 >= questions.length ? 0.3 : pressed ? 0.6 : 1 }]}
            >
              <Icon icon={ArrowRight01Icon} size={18} />
            </Pressable>
          </View>
        )}
      </View>

      <Text style={[styles.questionText, { color: theme.foreground }]}>{question.question}</Text>
      {multiple && <Text style={[styles.multiHint, { color: theme.muted }]}>Select one or more</Text>}

      {choices.length > 0 && (
        <View style={styles.choiceList}>
          {choices.map((option, position) => {
            const optionId = "id" in option && typeof option.id === "string" ? option.id : undefined
            const optionDesc = "description" in option && typeof option.description === "string" ? option.description : undefined
            const value = optionId ?? option.label
            const selected = textAnswer ? answerDraft.text === value : answerDraft.choices.includes(position)

            return (
              <Pressable
                key={position}
                disabled={busy}
                onPress={() => toggleChoice(position, value)}
                accessibilityRole={multiple ? "checkbox" : "radio"}
                accessibilityState={{ checked: selected, disabled: busy }}
                accessibilityLabel={optionDesc ? `${option.label}. ${optionDesc}` : option.label}
                style={({ pressed }) => [
                  styles.choiceRow,
                  {
                    backgroundColor: selected ? theme.secondary : "transparent",
                    borderColor: selected ? theme.foreground : theme.border,
                    opacity: pressed ? 0.72 : 1,
                  },
                ]}
              >
                {multiple ? (
                  <View
                    style={[
                      styles.checkbox,
                      {
                        borderColor: selected ? theme.foreground : theme.muted,
                        backgroundColor: selected ? theme.foreground : "transparent",
                      },
                    ]}
                  >
                    {selected && <Icon icon={Tick02Icon} size={12} color="background" />}
                  </View>
                ) : (
                  <View style={[styles.radio, { borderColor: selected ? theme.foreground : theme.muted }]}>
                    {selected && <View style={[styles.radioDot, { backgroundColor: theme.foreground }]} />}
                  </View>
                )}
                <View style={styles.choiceTextWrap}>
                  <Text style={[styles.choiceLabel, { color: theme.foreground }]}>{option.label}</Text>
                  {optionDesc && <Text style={[styles.choiceDesc, { color: theme.muted }]}>{optionDesc}</Text>}
                </View>
              </Pressable>
            )
          })}
        </View>
      )}

      {(textAnswer || custom) && (
        <TextInput
          value={answerDraft.text}
          onChangeText={text => updateAnswer({ text })}
          placeholder={question.isSecret ? "Secret value" : custom ? "Type your answer" : "Your answer"}
          placeholderTextColor={theme.muted}
          secureTextEntry={Boolean(question.isSecret)}
          autoComplete="off"
          autoCorrect={!question.isSecret}
          editable={!busy}
          accessibilityLabel={custom ? "Custom answer" : question.question}
          selectionColor={theme.mark}
          multiline={!question.isSecret}
          style={[
            styles.textInput,
            { color: theme.foreground, backgroundColor: theme.secondary, borderColor: theme.border },
          ]}
        />
      )}

      <View style={styles.optionsRow}>
        {(acp || dismissible) && (
          <ActionButton
            label={dismissible ? "Dismiss" : "Cancel"}
            disabled={!live || busy}
            loading={pendingKey === "cancel"}
            hint={!live ? "Requires a live connection" : undefined}
            onPress={() => submit("cancel", { id: approval.id, decision: "cancel" })}
          />
        )}
        <ActionButton
          label={actionLabel}
          primary
          disabled={primaryDisabled}
          loading={pendingKey === "submit"}
          hint={ready && !live ? "Requires a live connection" : undefined}
          onPress={handlePrimary}
        />
      </View>
      <ApprovalFooterNote live={live} error={error} />
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    gap: 12,
  },
  header: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  headerText: { flex: 1, gap: 2 },
  title: { fontSize: 16, lineHeight: 22, fontWeight: "600" },
  agent: { fontSize: 13, lineHeight: 18 },
  bodyText: { fontSize: 15, lineHeight: 21 },
  mutedText: { fontSize: 14, lineHeight: 20 },
  subBlock: { gap: 4 },
  subLabel: { fontSize: 12.5, lineHeight: 17, fontWeight: "500" },
  codeWell: { borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 },
  codeText: { fontFamily: monoFont, fontSize: 13.5, lineHeight: 20 },
  metaLine: { fontSize: 13, lineHeight: 18 },
  detailsWrap: { gap: 8 },
  detailsToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 36,
    alignSelf: "flex-start",
  },
  detailsToggleText: { fontSize: 13, lineHeight: 18 },
  planScroll: { maxHeight: 240, borderRadius: 12 },
  planContent: { padding: 12 },
  optionsRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 2 },
  optionButton: {
    minHeight: 44,
    borderRadius: 12,
    borderCurve: "continuous",
    paddingHorizontal: 16,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  optionLabel: { fontSize: 15, lineHeight: 20, fontWeight: "600" },
  spinner: { transform: [{ scale: 0.78 }] },
  errorText: { fontSize: 13.5, lineHeight: 19 },
  offlineNote: { fontSize: 13, lineHeight: 18 },
  questionHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  pageCount: { fontSize: 13, lineHeight: 18, fontVariant: ["tabular-nums"] },
  pagerButtons: { flexDirection: "row", alignItems: "center", gap: 2 },
  pagerButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  questionText: { fontSize: 16, lineHeight: 23, fontWeight: "500" },
  multiHint: { fontSize: 13, lineHeight: 18, marginTop: -6 },
  choiceList: { gap: 8 },
  choiceRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  radio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    marginTop: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  radioDot: { width: 8, height: 8, borderRadius: 4 },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 5,
    borderWidth: 1.5,
    marginTop: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  choiceTextWrap: { flex: 1, gap: 2 },
  choiceLabel: { fontSize: 15, lineHeight: 21, fontWeight: "500" },
  choiceDesc: { fontSize: 13, lineHeight: 18 },
  textInput: {
    fontSize: 15,
    lineHeight: 21,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  pressed: { opacity: 0.65 },
})
