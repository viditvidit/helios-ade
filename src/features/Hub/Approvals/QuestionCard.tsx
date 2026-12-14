import { ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons"
import { useRef, type FormEvent, type KeyboardEvent, type ReactNode } from "react"
import { AgentIcon } from "@/components/AgentIcon"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { codexAsyncUserInputRequest, participantDisplayLabel, type Approval, type ApprovalAnswer } from "@/shared/runtime"
import type { ApprovalDraft, QuestionDraft } from "./useApprovalDrafts"

type Question = NonNullable<Approval["questions"]>[number]
const emptyDraft: QuestionDraft = { choices: [], text: "" }

function usesTextAnswer(question: Question, acp: boolean) {
  return acp ? !question.options?.some(option => option.id !== undefined) : !question.options?.length
}

export function QuestionCard({ approval, questions, answer, draft, sourceDetails, updateDraft }: {
  approval: Approval
  questions: Question[]
  answer: (body: ApprovalAnswer) => void
  draft?: ApprovalDraft
  sourceDetails: ReactNode
  updateDraft: (changes: Partial<ApprovalDraft>) => void
}) {
  const focusQuestion = useRef(false)
  const acp = Boolean(approval.providerKind)
  const dismissible = approval.method === codexAsyncUserInputRequest
  const index = draft?.questionIndex ?? 0
  const question = questions[index]
  const currentAnswer = draft?.questions?.[index] ?? emptyDraft
  const options = question?.options ?? []
  const hasOther = (!acp || Boolean(question?.allowsOther)) && options.length > 0
  const choices = hasOther ? [...options, { label: "Something else" }] : options
  const textAnswer = question && usesTextAnswer(question, acp)
  const custom = hasOther && currentAnswer.choices.includes(options.length)
  const multiple = acp && !textAnswer && question?.multiple
  const inputId = `${approval.id}-answer`
  const titleId = `${approval.id}-agent`
  const agent = participantDisplayLabel(approval.participantName, approval.providerKind)
  const isLast = index + 1 >= questions.length
  const values = questions.map((item, position) => {
    const { choices, text } = draft?.questions?.[position] ?? emptyDraft
    if (usesTextAnswer(item, acp) || (!acp && choices.includes(item.options?.length ?? 0))) return text ? [text] : []
    const picks = choices.flatMap(choice => {
      const option = item.options?.[choice]
      return option ? [acp ? option.id ?? option.label : option.label] : []
    })
    // An ACP custom answer accompanies any selected choices.
    return item.allowsOther && choices.includes(item.options?.length ?? 0) && text.trim() ? [...picks, text.trim()] : picks
  })
  const unanswered = values.findIndex(value => value.length === 0)
  const ready = unanswered === -1
  const canContinue = ready || Boolean(values[index]?.length)
  const actionLabel = questions.length === 1 ? "Send answer" : ready ? "Send answers" : "Continue"

  function moveTo(position: number) {
    if (position < 0 || position >= questions.length) return
    focusQuestion.current = true
    updateDraft({ questionIndex: position })
  }

  function navigate(event: KeyboardEvent<HTMLFormElement>) {
    if (questions.length < 2 || event.defaultPrevented || event.nativeEvent.isComposing ||
      event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return
    if (event.target instanceof HTMLInputElement && event.target.type !== "radio" && event.target.type !== "checkbox") return
    event.preventDefault()
    moveTo(index + (event.key === "ArrowLeft" ? -1 : 1))
  }

  function updateAnswer(changes: Partial<QuestionDraft>) {
    updateDraft({ questions: { ...draft?.questions, [index]: { ...currentAnswer, ...changes } } })
  }

  function continueOrSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canContinue) return
    if (!ready) return moveTo(unanswered)
    answer({ id: approval.id, answers: Object.fromEntries(questions.map((item, position) => [item.id, { answers: values[position] }])) })
  }

  return <form aria-labelledby={titleId} tabIndex={questions.length > 1 ? 0 : undefined} onKeyDown={navigate} onSubmit={continueOrSend} className="shadow-[0_8px_24px_rgb(0_0_0/.15)] flex max-h-[min(60dvh,26rem)] min-h-0 min-w-0 flex-col rounded-2xl border border-border/30 bg-card text-sm text-card-foreground focus-visible:outline-2 focus-visible:outline-ring [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-ring">
    <header className="flex shrink-0 flex-col gap-1 px-4 pt-3 pb-1 text-xs text-muted-foreground">
      <div className="flex items-center gap-2">
        <AgentIcon agent={approval.providerKind ?? "codex"} identity={approval.participantName} compact />
        <h3 id={titleId} className="min-w-0 flex-1 wrap-anywhere font-medium text-foreground">{agent}</h3>
        {questions.length > 1 && <div role="group" aria-label="Question navigation" className="flex shrink-0 gap-1 [&_button:disabled]:bg-transparent [&_button:disabled]:opacity-50">
          <IconButton label="Previous question" title="Previous question (←)" aria-keyshortcuts="ArrowLeft" disabled={index === 0} onClick={() => moveTo(index - 1)}><Icon icon={ArrowLeft01Icon} /></IconButton>
          <IconButton label="Next question" title="Next question (→)" aria-keyshortcuts="ArrowRight" disabled={isLast} onClick={() => moveTo(index + 1)}><Icon icon={ArrowRight01Icon} /></IconButton>
        </div>}
      </div>
      {sourceDetails}
    </header>
    <div key={index} className="min-h-0 overflow-y-auto overscroll-contain px-4 py-2">
      {question && <fieldset className="min-w-0">
        <legend tabIndex={-1} ref={node => {
          if (node && focusQuestion.current) {
            node.focus({ preventScroll: true })
            focusQuestion.current = false
          }
        }} className="mb-2 w-full wrap-anywhere text-base leading-snug font-medium focus:outline-none">
          <span className="flex items-baseline gap-2">
            {questions.length > 1 && <span className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums">
              <span aria-hidden="true">{index + 1}/{questions.length}</span>
              <span className="sr-only">Question {index + 1} of {questions.length}. </span>
            </span>}
            <span className="min-w-0">{question.question}</span>
          </span>
        </legend>
        {multiple && <p className="mb-1 text-xs text-muted-foreground">Select one or more.</p>}
        {choices.length > 0 && <div className="grid gap-1.5">{choices.map((option, position) => {
          const value = option.id ?? option.label
          const selected = textAnswer ? currentAnswer.text === value : currentAnswer.choices.includes(position)
          return <label key={position} className="flex cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-1.5 has-checked:bg-accent has-disabled:cursor-default has-[input:enabled:not(:checked)]:hover:bg-muted has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-ring">
            <input className={`mt-0.5 size-3.5 shrink-0 cursor-pointer accent-primary focus-visible:outline-none disabled:cursor-default ${multiple ? "" :
              "appearance-none rounded-full border border-muted-foreground/70 checked:bg-[radial-gradient(circle,var(--foreground)_2px,transparent_2.5px)] disabled:opacity-55 forced-colors:appearance-auto forced-colors:[border:revert] forced-colors:[border-radius:revert] forced-colors:checked:bg-none"}`} type={multiple ? "checkbox" : "radio"} name={`${approval.id}-choice`} checked={selected} onChange={event => {
              if (textAnswer) updateAnswer({ text: value })
              else if (!multiple) updateAnswer({ choices: [position] })
              else updateAnswer({ choices: event.currentTarget.checked ? [...currentAnswer.choices, position] : currentAnswer.choices.filter(choice => choice !== position) })
            }} />
            <span className="min-w-0 flex-1 wrap-anywhere leading-snug">
              <span className="block font-medium">{option.label}</span>
              {option.description && <span className="mt-0.5 block text-xs text-muted-foreground">{option.description}</span>}
            </span>
          </label>
        })}</div>}
        {(textAnswer || custom) && <div className={choices.length ? "mt-2 grid gap-1.5" : undefined}>
          <Label htmlFor={inputId} className={custom ? undefined : "sr-only"}>{custom ? "Custom answer" : question.question}</Label>
          <Input id={inputId} type={question.isSecret ? "password" : "text"} autoComplete="off" required value={currentAnswer.text}
            onChange={event => updateAnswer({ text: event.target.value })} className="focus-visible:outline-2 focus-visible:outline-ring" />
        </div>}
      </fieldset>}
    </div>
    <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 px-4 pb-2">
      {draft?.error && <p role="alert" className="w-full wrap-anywhere text-xs text-destructive">Couldn’t send the response. {draft.error}</p>}
      {acp && <Button type="button" size="sm" variant="ghost" onClick={() => answer({ id: approval.id, decision: "cancel" })}>Cancel request</Button>}
      {dismissible && <Button type="button" size="sm" variant="ghost" onClick={() => answer({ id: approval.id, decision: "cancel" })}>Dismiss</Button>}
      <Button type="submit" size="sm" disabled={!canContinue}>{actionLabel}</Button>
    </footer>
  </form>
}
