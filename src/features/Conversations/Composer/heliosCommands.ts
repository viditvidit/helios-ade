/** Helios commands in the `/` menu, alongside the selected agent's own commands. */
export type HeliosMenuCommand = { name: string; description: string; token?: string; select?: () => void }

export function heliosMenuCommands({ delegate, compare }: {
  /** The chat can hand work to other models: a top-level or side chat with models to choose from. */
  delegate: boolean
  /** Turns on Compare in the model picker, when the chat allows it. */
  compare?: () => void
}): HeliosMenuCommand[] {
  return [
    // These insert the command; the model list opens after it.
    ...delegate ? [
      { name: "delegate", description: "Hand a task to another model" },
      { name: "consult", description: "Ask up to four models, read-only (add more with @)" },
      { name: "review", description: "Review changes with another model, or press Esc for the agent’s own review" },
    ] : [],
    ...compare ? [{ name: "compare", description: "Send this prompt to 2–4 models", select: compare }] : [],
  ]
}
