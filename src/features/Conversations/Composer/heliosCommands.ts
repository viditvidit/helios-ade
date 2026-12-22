/** Helios commands in the `/` menu, alongside the selected agent's own commands. */
export type HeliosMenuCommand = { name: string; description: string; select?: () => void }

export function heliosMenuCommands({ delegate, compare, device, model, reasoning, pr, watch }: {
  /** The chat can hand work to other models: a top-level or side chat with models to choose from. */
  delegate: boolean
  /** Turns on Compare in the model picker, when the chat allows it. */
  compare?: () => void
  /** The dock can switch this chat to another computer. */
  device: boolean
  /** Switches this chat's model via `/model`. */
  model?: boolean
  /** Switches this chat's reasoning effort via `/reasoning`. */
  reasoning?: boolean
  /** Runs Commit, Push & Create PR on the chat's checkout. */
  pr?: () => void
  /** Watches the pull request this chat created. */
  watch?: () => void
}): HeliosMenuCommand[] {
  return [
    // These insert the command; the model, reasoning, or computer list opens after it.
    ...delegate ? [
      { name: "delegate", description: "Hand a task to another model" },
      { name: "consult", description: "Ask up to four models, read-only (add more with @)" },
      { name: "review", description: "Review changes with another model, or press Esc for the agent’s own review" },
    ] : [],
    ...model ? [{ name: "model", description: "Switch this chat’s model" }] : [],
    ...reasoning ? [{ name: "reasoning", description: "Switch this chat’s reasoning effort" }] : [],
    ...compare ? [{ name: "compare", description: "Send this prompt to 2–4 models", select: compare }] : [],
    ...device ? [{ name: "device", description: "Run the next turn on another computer" }] : [],
    ...pr ? [{ name: "pr", description: "Commit, push, and create a pull request", select: pr }] : [],
    ...watch ? [{ name: "watch", description: "Wake this chat when its pull request’s CI fails, it conflicts, or someone comments", select: watch }] : [],
  ]
}
