// Writes src/shared/generativeUiGuide.ts from the generative UI schemas. Run with `npm run generate:ui-guide`
// after changing src/features/Conversations/GenerativeUi/schemas.ts. The hub ships the generated text, not OpenUI.
import { writeFileSync } from "node:fs"
import { createLibrary, defineComponent } from "@openuidev/lang-core"
import { generativeUiExamples, generativeUiInteractiveExample, generativeUiRoot, generativeUiSchemas } from "../src/features/Conversations/GenerativeUi/schemas.ts"

const library = createLibrary({ root: generativeUiRoot,
  components: Object.values(generativeUiSchemas).map(schema => defineComponent({ ...schema, component: null } as Parameters<typeof defineComponent>[0])) })
const prompt = library.prompt({
  preamble: "Helios renders openui-lang fences in your reply as native components in its own theme. Markdown outside fences renders as usual.",
  examples: generativeUiExamples,
  additionalRules: [
    "Wrap each program in a ```openui-lang fence inside your normal Markdown reply. Every fence is a complete program with its own root; it never edits an earlier one.",
    "Use a fence only when structure shows something prose cannot. Skip one that repeats the prose, holds a single short note, or lists finished work as Steps or a ticked Checklist.",
    "Choose by content: Findings for review results, Checks for tests and builds, Compare for before and after, LineChart for change over time or versions, BarChart to compare values, Breakdown for shares of a whole, Stats for two to four headline numbers (with a trend when you have one), Checklist for what the user still has to do. Use a Table only when rows share several columns.",
    "Report only what you verified. A check you did not run is \"not run\", and a finding is fixed only after you fixed it.",
    "Use Steps for an ordered flow or timeline. For a branching flow or architecture, write a ```mermaid fence instead; Helios renders it as a diagram.",
    "Color carries meaning: tone is only for status (success, warning, error). Use color (indigo, pink, cyan, violet, teal) to group or distinguish things, such as a Card's topic or colored Table cells. Charts color their series automatically.",
    "Put one program in a fence. Keep explanatory prose outside it, and do not restate the fence's content in prose.",
    "Choices send a normal follow-up message to you when the user clicks; write their labels as the user's words.",
    "Use GitHubItem for a pull request or issue you worked on so the user can open it. Never list items you only read, and never list files this turn changed: Helios shows them in a card beneath the reply.",
    "Put Choices last; Helios moves them to the end of the reply.",
    "To collect several typed values (Form), show a row of labels (Tags), or list the files of a pull request or commit (DiffSummary), call helios_ui_guide with section \"more\".",
    "For filters or switches that should update without asking you again, call helios_ui_guide with section \"interactive\" before writing the program.",
    "Use \\(...\\), \\[...\\], or $$...$$ for math (never single $). When the user wants to see a design first, or a UI before and after, call helios_ui_guide with section \"mockups\", reply with the preview, and update it for each design change until the user says to build.",
    "Never put secrets, credentials, or file contents the user did not ask for into components.",
  ],
})
// Components few replies need keep their syntax in an on-demand section, so every new session does not carry it.
const onDemand = { interactive: ["Picker"], more: ["Form", "Tags", "DiffSummary"] }
const signature = (name: string) => {
  const line = prompt.split("\n").find(line => line.startsWith(`${name}(`))
  if (!line) throw new Error(`Could not locate ${name} in the @openuidev/lang-core prompt output`)
  return line
}
let guide = prompt
for (const name of Object.values(onDemand).flat()) guide = guide.replace(`${signature(name)}\n`, "").replaceAll(` | ${name}`, "")
guide = guide.replace(/^Props marked `\$binding.*\n/m, "")
// The interactive section holds only what bindings add (variables, expressions, built-in functions), so the core guide stays small.
const core = new Set(prompt.split("\n"))
const added = library.prompt({ bindings: true, builtinFunctions: true }).split("\n").filter(line => !core.has(line))
// Keep the syntax and function reference. The rest of the bindings prompt (preamble, statement order) repeats or contradicts the core guide.
const start = added.findIndex(line => line.startsWith("8. Declare"))
const end = added.findIndex(line => line.startsWith("WRONG:"))
if (start < 0 || end < start) throw new Error("Could not locate interactive bindings section in @openuidev/lang-core prompt output")
const interactive = added.slice(start, end + 1).join("\n")
const mockups = `Static UI mockups and SVG sketches

Rules
- Use \`\`\`html-preview (optional title) or \`\`\`svg-preview; plain \`html\`/\`svg\` stay code. Scripts, network, forms, and navigation are blocked.
- Multi-view (max 6): shared \`<style>\` first, then \`<!-- view: Label -->\` per view (2 views get Split).
- For Helios UI, read the real component first and start from the kit. For any other product, use that project's own look.
- Once a design has a preview, update it for each design change and wait until the user says to build.
- Previews are static. Say which drag, animation, or other interaction is missing, and attach a recording with \`helios_attach\` once it runs in the app.

Kit (auto in \`html-preview\`, light + dark; states: .is-active .is-disabled/:disabled .is-invalid .is-focus .is-checked)
- .h-btn (-outline -secondary -ghost -destructive -sm -xs) | .h-icon-btn (-xs -md -outline)
- .h-badge (-running -waiting -success -warning -error -outline -primary)
- .h-card (-subtle -header -body; unpads around .h-row/.h-card-header) | .h-row (-compact -interactive -main -title -desc)
- .h-tabs (-line) .h-tab | .h-input (-sm) | .h-switch | .h-menu .h-popover .h-menu-item (.is-destructive) .h-menu-sep .h-menu-label
- .h-bubble (-user -assistant -outline -primary -error) | .h-link .h-kbd .h-muted .h-diff-add .h-diff-del

Icons: \`<svg data-icon="NAME"></svg>\`, 16px (.h-icon-xs 12, -sm 14, -lg 20). \`<use>\` is removed.
- check check-circle close plus search settings more chevron-left chevron-right chevron-up chevron-down external send copy edit trash refresh play pause expand download sidebar alert warning info help clock lock folder file code terminal chat git-branch git-pr git-commit computer laptop server globe skill
- Agent logos: codex cursor claude antigravity opencode copilot gemini kilo qwen vibe kimi bob muse junie openclaw warp amp devin kiro auggie goose cline deepagents factory-droid

Tokens (no hard-coded status colors/grays)
- Surfaces: --background --foreground --settings-surface --terminal-surface --border --input --ring --radius --radius-pill --font-mono; +-foreground: --card --popover --sidebar (+--sidebar-border) --secondary --muted --accent --primary
- Status/diff: --stopped --diff-additions --diff-deletions; +-background: --success --destructive --running --attention --waiting
- Links/mentions: --file-mention --folder-mention --device-mention --skill-mention --scratchpad-mention
- Charts: --chart-indigo --chart-pink --chart-cyan --chart-violet --chart-teal

\`\`\`html-preview Delegation row
<style>.m{display:flex;align-items:center;gap:6px;font-size:12px}</style>
<!-- view: Before -->
<div class="h-card"><div class="h-row"><div class="h-row-main"><div class="h-row-title">Audit auth</div><div class="h-row-desc">Running</div></div><button class="h-btn h-btn-outline h-btn-sm">Stop</button></div></div>
<!-- view: After -->
<div class="h-card h-card-subtle"><div class="h-row"><div class="h-row-main"><div class="h-row-title">Audit auth</div><div class="m h-muted"><svg data-icon="codex" class="h-icon-sm"></svg>GPT-5 <span class="h-diff-add">+42</span><span class="h-diff-del">-8</span></div></div><span class="h-badge h-badge-running">Running</span><button class="h-icon-btn" aria-label="Pause"><svg data-icon="pause"></svg></button></div></div>
\`\`\``
const sections = {
  interactive: `Interactive programs: $variables, expressions, and built-in functions.\n\n${onDemand.interactive.map(signature).join("\n")}\n\n${interactive}\n\n${generativeUiInteractiveExample}\n\nOnly Picker writes a $variable. Declare each $variable first with its default, and keep it to simple filters and switches.`,
  mockups,
  more: `More components. Use them in a Stack, Card, or Tabs like the ones in the core guide.\n\n${onDemand.more.map(signature).join("\n")}\n\nForm sends its values to you as a normal follow-up message; write its labels as the user's words.`,
}
const target = new URL("../src/shared/generativeUiGuide.ts", import.meta.url)
writeFileSync(target, `// Generated by scripts/generateUiGuide.ts. Do not edit by hand.\nexport const generativeUiGuide = ${JSON.stringify(guide)}\nexport const generativeUiSections: Record<string, string> = ${JSON.stringify(sections)}\n`)
console.log(`Wrote ${guide.length} core, ${sections.interactive.length} interactive and ${sections.more.length} more characters to ${target.pathname}`)
