import { useToast } from "@/components/ui/toast"
import { useState } from "react"
import type { Model, SendPrompt } from "@/shared/runner"
import type { Session } from "@/features/Sessions"

const commands = [
  { name: "model", description: "Choose a model" },
  { name: "reasoning", description: "Adjust reasoning effort" },
  { name: "fast", description: "Toggle Fast mode" },
  { name: "plan", description: "Toggle Plan mode or send a planning prompt" },
  { name: "goal", description: "Set a persistent goal" },
  { name: "compact", description: "Compact this participant’s context" },
  { name: "review", description: "Review changes, optionally against a base branch" },
  { name: "side", description: "Open a side chat about this conversation" },
] as const

type CommandName = typeof commands[number]["name"]

export function useComposerCommands({ session, model, hasModels, canRun, nativeCommands, running, edit, send, createSideChat }: {
  session: Session
  model?: Model
  hasModels: boolean
  canRun: boolean
  nativeCommands: boolean
  running: boolean
  edit: (update: Partial<Session>) => void
  send: SendPrompt
  createSideChat?: (prompt: string) => void
}) {
  const [picker, setPicker] = useState<"model" | "reasoning">()
  const toast = useToast()
  const setNotice = ({ text, error }: { text: string; error?: boolean }) => toast(text, error)
  const match = /^\s*\/([a-z]+)(?:\s+([\s\S]*))?$/i.exec(session.draft)
  const command = commands.find(entry => entry.name === match?.[1].toLowerCase())

  function unavailable(name: CommandName) {
    if (name === "side") return createSideChat ? undefined : "Open a primary chat to start a side chat."
    if (running) return "Finish or stop the current turn first."
    if (name === "model" && !hasModels) return "Connect an agent in Settings to choose a model."
    if (name === "reasoning" && !model?.reasoningEfforts?.length) return "Choose a model with adjustable reasoning effort."
    if (name === "fast" && !model?.supportsFast) return "This model does not offer Fast mode."
    if (name === "goal" || name === "compact" || name === "review") {
      if (!nativeCommands) return "Use local execution or a device-owned account."
      if (!canRun) return "Select an available Codex participant and wait for workspace operations to finish."
      if (name === "compact" && !session.turns.length && !session.importInfo) return "Send a message before compacting context."
    }
  }

  function execute(name: CommandName, args = "") {
    const reason = unavailable(name)
    if (reason) { setNotice({ text: reason, error: true }); return }
    if ((name === "model" || name === "reasoning" || name === "compact") && args) {
      setNotice({ text: `Use /${name} without arguments.`, error: true })
      return
    }
    switch (name) {
      case "side":
        createSideChat?.(args)
        break
      case "model":
      case "reasoning":
        edit({ draft: "" })
        setPicker(name)
        break
      case "fast": {
        const setting = args.toLowerCase()
        if (setting && setting !== "on" && setting !== "off") {
          setNotice({ text: "Use /fast, /fast on, or /fast off.", error: true })
          return
        }
        const fast = setting ? setting === "on" : !(session.fast ?? model?.defaultFast)
        edit({ draft: "", fast })
        setNotice({ text: fast ? "Fast mode on" : "Fast mode off" })
        break
      }
      case "plan":
        if (args) {
          if (!canRun) { setNotice({ text: "Select an available Codex participant before sending a plan prompt.", error: true }); return }
          edit({ draft: "" })
          void send(args, "plan")
        } else {
          const mode = session.mode === "plan" ? "build" : "plan"
          edit({ draft: "", mode })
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
  }

  return {
    picker, closePicker: () => setPicker(undefined),
    items: commands.map(({ name, description }) => ({ name, description: unavailable(name) ?? description, select: () => execute(name) })),
    submit: command ? () => execute(command.name, match?.[2]?.trim()) : undefined,
  }
}
