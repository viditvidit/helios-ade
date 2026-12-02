// Component schemas for generative UI replies. The renderer and scripts/generateUiGuide.ts both read this file,
// so it imports only Zod and OpenUI's `reactive` marker and stays free of React components and path aliases.
import { reactive } from "@openuidev/react-lang"
import { z } from "zod"

const tone = z.enum(["neutral", "success", "warning", "error"])
// Categorical colors for series, groups, and tags. Status meaning uses tone instead.
export const accents = ["indigo", "pink", "cyan", "violet", "teal"] as const
const accent = z.enum(accents)

const text = { name: "Text", description: "A paragraph of plain text. Use for short notes between components.",
  props: z.object({ text: z.string(), muted: z.boolean().optional().describe("Secondary text") }) }

const callout = { name: "Callout", description: "A highlighted note, warning, or result.",
  props: z.object({ title: z.string(), text: z.string().optional(), tone: tone.optional() }) }

const stats = { name: "Stats", description: "A row of two to four key numbers.",
  props: z.object({ items: z.array(z.object({
    label: z.string(), value: z.string().describe("Formatted value, such as \"42 ms\" or \"98%\""),
    detail: z.string().optional().describe("Change or context, such as \"+12% since Monday\""), tone: tone.optional(),
    trend: z.array(z.number()).optional().describe("Recent values, oldest first, drawn as a sparkline"), color: accent.optional(),
  })) }) }

const table = { name: "Table", description: "Rows of comparable records. Keep cells short.",
  props: z.object({ columns: z.array(z.string()), rows: z.array(z.array(z.union([z.string(), z.number(), z.object({ tag: z.string(), color: accent.optional() }).describe("A colored label cell")]))), caption: z.string().optional() }) }

const barChart = { name: "BarChart", description: "Horizontal bars comparing up to 12 values on one scale.",
  props: z.object({ data: z.array(z.object({ label: z.string(), value: z.number() })), unit: z.string().optional().describe("Suffix such as \"ms\" or \"%\""), color: accent.optional() }) }

const lineChart = { name: "LineChart", description: "Values over an ordered axis such as time or versions. Up to five series.",
  props: z.object({ labels: z.array(z.string()).describe("X axis labels, oldest first"),
    series: z.array(z.object({ name: z.string(), values: z.array(z.number()) })), unit: z.string().optional() }) }

const breakdown = { name: "Breakdown", description: "How a whole splits into parts, as one segmented bar with a legend and percentages.",
  props: z.object({ items: z.array(z.object({ label: z.string(), value: z.number() })), unit: z.string().optional() }) }

const steps = { name: "Steps", description: "An ordered flow, process, or timeline. Prefer it over a table for sequences.",
  props: z.object({ items: z.array(z.object({ title: z.string(), detail: z.string().optional(),
    status: z.enum(["done", "current", "pending"]).optional().describe("Omit for a plain sequence") })) }) }

const tags = { name: "Tags", description: "A row of short colored labels, such as components, owners, or categories.",
  props: z.object({ items: z.array(z.object({ label: z.string(), color: accent.optional() })) }) }

const checklist = { name: "Checklist", description: "Steps or requirements with their status.",
  props: z.object({ items: z.array(z.object({ label: z.string(), done: z.boolean(), detail: z.string().optional() })) }) }

const choices = { name: "Choices", description: "Buttons the user can click to send a follow-up. Use for next steps or a pick-one decision.",
  props: z.object({ options: z.array(z.object({
    label: z.string(), message: z.string().optional().describe("Message sent when clicked; defaults to the label"), description: z.string().optional(),
  })), prompt: z.string().optional() }) }

const form = { name: "Form", description: "Collects a few values and sends them as a follow-up message.",
  props: z.object({ fields: z.array(z.object({
    name: z.string(), label: z.string(), kind: z.enum(["text", "textarea", "select"]).optional(),
    options: z.array(z.string()).optional().describe("Choices for a select field"), placeholder: z.string().optional(), required: z.boolean().optional(),
  })), submitLabel: z.string() }) }

const picker = { name: "Picker", description: "Segmented choice bound to a $variable. Picking an option changes the $variable instantly, with no message to you. Needs the interactive section of helios_ui_guide: read it before using Picker.",
  props: z.object({ options: z.array(z.string()).describe("Two to six short options"), value: reactive(z.string()), label: z.string().optional() }) }

const gitHubItem = { name: "GitHubItem", description: "A pull request, issue, or commit on GitHub. Clicking opens it in the workbench. Use for items you worked on or are discussing.",
  props: z.object({ ref: z.string().describe("owner/repo#123 or a github.com URL"), title: z.string().optional(), detail: z.string().optional().describe("Status or why it matters") }) }

const diffSummary = { name: "DiffSummary", description: "Changed files with line counts. Clicking a file opens it in the workbench. List only files you changed or reviewed. For files of a pull request or commit that are not in the checkout, pass its ref so a click opens that item's files on GitHub.",
  props: z.object({ files: z.array(z.object({ path: z.string(), additions: z.number().optional(), deletions: z.number().optional(), note: z.string().optional() })), title: z.string().optional(), ref: z.string().optional().describe("owner/repo#123 or a github.com URL of the PR or commit these files come from") }) }

// A child slot lists the props schemas it accepts; OpenUI resolves each to its component by name.
const leaves = [text.props, callout.props, stats.props, table.props, barChart.props, lineChart.props, breakdown.props, steps.props, tags.props,
  checklist.props, choices.props, form.props, picker.props, gitHubItem.props, diffSummary.props] as const

const card = { name: "Card", description: "Groups related content under a title.",
  props: z.object({ title: z.string(), children: z.array(z.union(leaves)), description: z.string().optional(), color: accent.optional() }) }


const tabs = { name: "Tabs", description: "Switches between two to five alternative views.",
  props: z.object({ items: z.array(z.object({ label: z.string(), children: z.array(z.union([card.props, ...leaves])) })) }) }

const stack = { name: "Stack", description: "The root. Lays out its children vertically.",
  props: z.object({ children: z.array(z.union([tabs.props, card.props, ...leaves])) }) }

export const generativeUiSchemas = { stack, tabs, card, text, callout, stats, table, barChart, lineChart, breakdown, steps, tags, checklist, choices, form, picker, gitHubItem, diffSummary }
export const generativeUiRoot = stack.name

export const generativeUiExamples = [`Comparison with a decision:
\`\`\`openui-lang
root = Stack([summary, options, next])
summary = Stats([{label: "Bundle", value: "182 KB", detail: "-24 KB", tone: "success"}, {label: "Build", value: "41 s"}])
options = Table(["Option", "Effort", "Risk"], [["Lazy-load charts", "Low", {tag: "Low", color: "teal"}], ["Split vendor chunk", "Medium", {tag: "Medium", color: "pink"}]])
next = Choices([{label: "Lazy-load charts"}, {label: "Split vendor chunk"}], "Which should I implement?")
\`\`\``, `Trend and share with a flow:
\`\`\`openui-lang
root = Stack([kpis, card, flow])
kpis = Stats([{label: "p95 latency", value: "182 ms", detail: "-18% this week", tone: "success", trend: [240, 231, 220, 205, 190, 182], color: "cyan"}, {label: "Errors", value: "0.4%", trend: [0.9, 0.7, 0.6, 0.4]}])
card = Card("Where time goes", [latency, split], "Last 6 deploys", "indigo")
latency = LineChart(["v1.8", "v1.9", "v2.0", "v2.1"], [{name: "API", values: [210, 198, 190, 182]}, {name: "Render", values: [95, 92, 80, 74]}], "ms")
split = Breakdown([{label: "Network", value: 92}, {label: "Render", value: 74}, {label: "Parse", value: 16}], "ms")
flow = Steps([{title: "Request", detail: "Router resolves the chat", status: "done"}, {title: "Dispatch", detail: "Hub starts the run", status: "current"}, {title: "Record", status: "pending"}])
\`\`\``, `Work you did, with its links:
\`\`\`openui-lang
root = Stack([pr, files])
pr = GitHubItem("acme/web#482", "Cache plugin skill scans", "Open, checks passing")
files = DiffSummary([{path: "hub/pluginSkills.ts", additions: 41, deletions: 6}, {path: "hub/README.md", additions: 3, deletions: 1}], "Changed in this PR")
\`\`\``]

/** Shown only by the interactive section of helios_ui_guide. */
export const generativeUiInteractiveExample = `Switch a view without a model round trip:
\`\`\`openui-lang
$region = "All"
root = Stack([pick, Text("Region: " + $region), $region == "EU" ? eu : $region == "US" ? us : all])
pick = Picker(["All", "EU", "US"], $region, "Region")
all = Table(["Region", "Orders"], [["EU", 12], ["US", 30]])
eu = Table(["Region", "Orders"], [["EU", 12]])
us = Table(["Region", "Orders"], [["US", 30]])
\`\`\``
