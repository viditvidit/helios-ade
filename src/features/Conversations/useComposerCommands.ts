import { useToast } from "@/components/ui/toast"
import type { Model, SendPrompt } from "@/shared/runner"
import type { Session } from "@/features/Sessions"

const commands = [
  { name: "fast", description: "Toggle Fast mode" },
  { name: "plan", description: "Toggle Plan mode or send a planning prompt" },
  { name: "goal", description: "Set a persistent goal" },
  { name: "compact", description: "Compact this participant’s context" },
  { name: "review", description: "Review changes, optionally against a base branch" },
] as const

type CommandName = typeof commands[number]["name"]

export function useComposerCommands({ session, model, canRun, nativeCommands, running, edit, send }: {
  session: Session
  model?: Model
  canRun: boolean
  nativeCommands: boolean
  running: boolean
  edit: (update: Partial<Session>) => void
  send: SendPrompt
}) {
  const toast = useToast()
  const setNotice = ({ text, error }: { text: string; error?: boolean }) => toast(text, error)
  const match = /^\s*\/([a-z]+)(?:\s+([\s\S]*))?$/i.exec(session.draft)
  const available = model ? commands.filter(({ name }) => {
    if (name === "fast") return model.supportsFast
    if (name === "plan") return model.capabilities?.readOnlyPlan
    return nativeCommands
  }) : []
  const command = available.find(entry => entry.name === match?.[1].toLowerCase())

  function unavailable(name: CommandName) {
    if (running) return "Finish or stop the current turn first."
    if (name === "fast" && !model?.supportsFast) return "This model does not offer Fast mode."
    if (name === "goal" || name === "compact" || name === "review") {
      if (!nativeCommands) return "Use local execution or a device-owned account."
      if (!canRun) return "Select an available agent and wait for workspace operations to finish."
      if (name === "compact" && !session.turns.length && !session.importInfo) return "Send a message before compacting context."
    }
  }

  function execute(name: CommandName, args = "", draft = "") {
    const reason = unavailable(name)
    if (reason) { setNotice({ text: reason, error: true }); return }
    if (name === "compact" && args) {
      setNotice({ text: `Use /${name} without arguments.`, error: true })
      return
    }
    switch (name) {
      case "fast": {
        const setting = args.toLowerCase()
        if (setting && setting !== "on" && setting !== "off") {
          setNotice({ text: "Use /fast, /fast on, or /fast off.", error: true })
          return
        }
        const fast = setting ? setting === "on" : !(session.fast ?? model?.defaultFast)
        edit({ draft, fast })
        setNotice({ text: fast ? "Fast mode on" : "Fast mode off" })
        break
      }
      case "plan":
        if (args) {
          if (!canRun) { setNotice({ text: "Select an available agent before sending a plan prompt.", error: true }); return }
          edit({ draft: "" })
          void send(args, "plan")
        } else {
          const mode = session.mode === "plan" ? "build" : "plan"
          edit({ draft, mode })
          setNotice({ text: mode === "plan" ? "Plan mode on" : "Build mode on" })
        }
        break
      case "goal":
        if (!args) {
          edit({ draft: "/goal " })
          setNotice({ text: "Enter an objective after /goal." })
        } else if (args.length > 4000) {
          setNotice({ text: "Keep the goal within 4,000 characters.", error: true })
        } else void send(args, "build", { kind: "goal" })
        break
      case "compact":
        void send("Compact context", "plan", { kind: "compact" })
        break
      case "review":
        if (args && !/^[^\s\x00-\x1f]{1,255}$/.test(args)) {
          setNotice({ text: "Enter a single base branch after /review.", error: true })
        } else void send(args ? `Review changes against ${args}` : "Review uncommitted changes", "plan", { kind: "review", baseBranch: args || undefined })
        break
    }
    return true
  }

  return {
    items: available.map(({ name, description }) => ({
      name, description: unavailable(name) ?? description, select: () => execute(name),
      selectInline: name === "fast" || name === "plan" ? (draft: string) => execute(name, "", draft) === true : undefined,
    })),
    submit: command ? () => execute(command.name, match?.[2]?.trim()) : undefined,
  }
}
