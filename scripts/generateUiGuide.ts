// Writes src/shared/generativeUiGuide.ts from the generative UI schemas. Run with `npm run generate:ui-guide`
// after changing src/features/Conversations/GenerativeUi/schemas.ts. The hub ships the generated text, not OpenUI.
import { writeFileSync } from "node:fs"
import { createLibrary, defineComponent } from "@openuidev/lang-core"
import { generativeUiExamples, generativeUiInteractiveExample, generativeUiRoot, generativeUiSchemas } from "../src/features/Conversations/GenerativeUi/schemas.ts"

const library = createLibrary({ root: generativeUiRoot,
  components: Object.values(generativeUiSchemas).map(schema => defineComponent({ ...schema, component: null } as Parameters<typeof defineComponent>[0])) })
const guide = library.prompt({
  preamble: "Helios renders openui-lang fences in your reply as native components in its own theme. Markdown outside fences renders as usual.",
  examples: generativeUiExamples,
  additionalRules: [
    "Wrap each program in a ```openui-lang fence inside your normal Markdown reply. Every fence is a complete program with its own root; it never edits an earlier one.",
    "Use a fence only when structure helps: comparisons, metrics, status, checklists, or choices the user can click. Answer in plain Markdown otherwise.",
    "Show numbers visually: LineChart for change over time or versions, BarChart to compare values, Breakdown for shares of a whole, and Stats with a trend for headline metrics.",
    "Use Steps for an ordered flow or timeline. For a branching flow or architecture, write a ```mermaid fence instead; Helios renders it as a diagram.",
    "Color carries meaning: tone is only for status (success, warning, error). Use color (indigo, pink, cyan, violet, teal) to group or distinguish things, such as a Card's topic, Tags, or colored Table cells. Charts color their series automatically.",
    "Put one program in a fence. Keep explanatory prose outside it, and do not restate the fence's content in prose.",
    "Choices and Form send a normal follow-up message to you when the user clicks; write their labels as the user's words.",
    "Use GitHubItem for a pull request or issue you worked on so the user can open it. Never list items you only read, and never list files this turn changed: Helios shows them in a card beneath the reply.",
    "Put Choices last; Helios moves them to the end of the reply.",
    "For filters or switches that should update without asking you again, call helios_ui_guide with section \"interactive\" before writing the program.",
    "Use \\(...\\), \\[...\\], or $$...$$ for math (never single $). For static HTML/SVG UI mockups or before/after comparisons, call helios_ui_guide with section \"mockups\".",
    "Never put secrets, credentials, or file contents the user did not ask for into components.",
  ],
})
// The interactive section holds only what bindings add (variables, expressions, built-in functions), so the core guide stays small.
const core = new Set(guide.split("\n"))
const added = library.prompt({ bindings: true, builtinFunctions: true }).split("\n").filter(line => !core.has(line))
// Keep the syntax and function reference. The rest of the bindings prompt (preamble, statement order) repeats or contradicts the core guide.
const start = added.findIndex(line => line.startsWith("8. Declare"))
const end = added.findIndex(line => line.startsWith("WRONG:"))
if (start < 0 || end < start) throw new Error("Could not locate interactive bindings section in @openuidev/lang-core prompt output")
const interactive = added.slice(start, end + 1).join("\n")
const mockups = `Static UI mockups and SVG sketches in replies

- Use a \`\`\`html-preview (optional title on the opening fence) or \`\`\`svg-preview fence. Ordinary \`html\` and \`svg\` fences stay source code.
- Helios labels the preview **Mockup** once the fence closes. Scripts, external resources, form submission and navigation are blocked. Use helios_attach for captured screenshots and recordings.
- Theme CSS variables (--background, --foreground, --card, --muted, --muted-foreground, --border, --primary, --radius) are available in both light and dark mode.
- For before/after or multi-view mockups (up to 6 views), place shared \`<style>\` first and separate views with comments on their own lines.

\`\`\`html-preview Save button
<style>
  .btn { padding: 6px 12px; border-radius: 6px; font: inherit; border: 1px solid var(--border); }
</style>
<!-- view: Before -->
<button class="btn">Submit</button>
<!-- view: After -->
<button class="btn" style="background: var(--primary); color: var(--primary-foreground)">Save changes</button>
\`\`\``
const sections = {
  interactive: `Interactive programs: $variables, expressions, and built-in functions.\n\n${interactive}\n\n${generativeUiInteractiveExample}\n\nOnly Picker writes a $variable. Declare each $variable first with its default, and keep it to simple filters and switches.`,
  mockups,
}
const target = new URL("../src/shared/generativeUiGuide.ts", import.meta.url)
writeFileSync(target, `// Generated by scripts/generateUiGuide.ts. Do not edit by hand.\nexport const generativeUiGuide = ${JSON.stringify(guide)}\nexport const generativeUiSections: Record<string, string> = ${JSON.stringify(sections)}\n`)
console.log(`Wrote ${guide.length} core and ${sections.interactive.length} interactive characters to ${target.pathname}`)
