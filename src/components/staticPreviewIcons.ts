import {
  Add01Icon, Alert02Icon, AlertCircleIcon, ArrowDown01Icon, ArrowExpand01Icon,
  ArrowLeft01Icon, ArrowRight01Icon, ArrowUp01Icon, ArrowUp02Icon, ArrowUpRight01Icon,
  BubbleChatIcon, Cancel01Icon, CheckmarkCircle02Icon, Clock01Icon, ComputerIcon,
  ComputerTerminal01Icon, Copy01Icon, CubeIcon, Delete02Icon, Download04Icon,
  Edit03Icon, File01Icon, Folder01Icon, GitBranchIcon, GitCommitIcon,
  GitPullRequestIcon, Globe02Icon, HelpCircleIcon, InformationCircleIcon, LaptopIcon,
  MoreHorizontalIcon, PauseIcon, PlayIcon, ReloadIcon, Search01Icon,
  ServerStack01Icon, Settings01Icon, SidebarLeftIcon, SourceCodeIcon, SquareLock01Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons"
import type { IconSvgElement } from "@hugeicons/react"
import antigravityRaw from "@/assets/antigravity.svg?raw"
import claudeRaw from "@/assets/claude-code.svg?raw"
import auggieRaw from "@/assets/auggie-acp.svg?raw"
import gooseRaw from "@/assets/goose-acp.svg?raw"
import kiroRaw from "@/assets/kiro-acp.svg?raw"
import devinRaw from "@/assets/devin-acp.svg?raw"
import clineRaw from "@/assets/cline-acp.svg?raw"
import deepagentsRaw from "@/assets/deepagents-acp.svg?raw"
import factoryDroidRaw from "@/assets/factory-droid-acp.svg?raw"
import { agentLogoAliases, agentSvglLogos } from "./AgentIcon"

type Attributes = Record<string, unknown>
type Drawing = { attributes: string; body: string }

const hugeicons: Record<string, IconSvgElement> = {
  check: Tick02Icon,
  "check-circle": CheckmarkCircle02Icon,
  close: Cancel01Icon,
  plus: Add01Icon,
  search: Search01Icon,
  settings: Settings01Icon,
  more: MoreHorizontalIcon,
  "chevron-left": ArrowLeft01Icon,
  "chevron-right": ArrowRight01Icon,
  "chevron-up": ArrowUp01Icon,
  "chevron-down": ArrowDown01Icon,
  external: ArrowUpRight01Icon,
  send: ArrowUp02Icon,
  copy: Copy01Icon,
  edit: Edit03Icon,
  trash: Delete02Icon,
  refresh: ReloadIcon,
  play: PlayIcon,
  pause: PauseIcon,
  expand: ArrowExpand01Icon,
  download: Download04Icon,
  sidebar: SidebarLeftIcon,
  alert: AlertCircleIcon,
  warning: Alert02Icon,
  info: InformationCircleIcon,
  help: HelpCircleIcon,
  clock: Clock01Icon,
  lock: SquareLock01Icon,
  folder: Folder01Icon,
  file: File01Icon,
  code: SourceCodeIcon,
  terminal: ComputerTerminal01Icon,
  chat: BubbleChatIcon,
  "git-branch": GitBranchIcon,
  "git-pr": GitPullRequestIcon,
  "git-commit": GitCommitIcon,
  computer: ComputerIcon,
  laptop: LaptopIcon,
  server: ServerStack01Icon,
  globe: Globe02Icon,
  skill: CubeIcon,
}

const rawAgentSvgs: Record<string, string> = {
  antigravity: antigravityRaw,
  claude: claudeRaw,
  devin: devinRaw,
  kiro: kiroRaw,
  auggie: auggieRaw,
  goose: gooseRaw,
  cline: clineRaw,
  deepagents: deepagentsRaw,
  "factory-droid": factoryDroidRaw,
}

const escaped = (value: unknown) => String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")
const kebab = (name: string) => name.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)
// SVG keeps these in camel case; React spells every other attribute that way too.
const camelCase = /^(?:viewBox|preserveAspectRatio|spreadMethod|stdDeviation|(?:gradient|pattern|patternContent|clipPath|filter|mask|maskContent|primitive)(?:Units|Transform))$/

function attributeMarkup(attributes: Attributes) {
  return Object.entries(attributes).filter(([name, value]) => value != null && name !== "key" && name !== "children").map(([name, value]) => {
    if (name === "style") return ` style="${escaped(Object.entries(value as Attributes).map(([key, part]) => `${kebab(key)}:${part}`).join(";"))}"`
    return ` ${name === "className" ? "class" : camelCase.test(name) ? name : kebab(name)}="${escaped(value)}"`
  }).join("")
}

/** Markup for a logo component, which is a plain SVG tree, without shipping React's server renderer. */
function elementMarkup(node: unknown): string {
  if (node == null || typeof node === "boolean") return ""
  if (Array.isArray(node)) return node.map(elementMarkup).join("")
  if (typeof node !== "object") return escaped(node)
  const { type, props } = node as { type: unknown; props: Attributes }
  if (typeof type === "function") return elementMarkup(type(props))
  const children = elementMarkup(props.children)
  return typeof type === "string" ? `<${type}${attributeMarkup(props)}>${children}</${type}>` : children
}

/** Splits a logo into its drawing attributes and body. Its ids get the logo's name, so two logos cannot share a gradient or mask. */
function logoDrawing(name: string, markup: string): Drawing | undefined {
  const [, opening, inner] = /<svg\b([^>]*)>([\s\S]*)<\/svg>/i.exec(markup) ?? []
  if (inner === undefined) return
  const attributes = [...opening.matchAll(/\s(?:viewBox|fill|clip-rule|fill-rule|stroke(?:-[a-z]+)?)="[^"]*"/g)].join("")
  const ids = new Set([...inner.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]))
  const body = inner.replace(/<title\b[^>]*>[\s\S]*?<\/title>/gi, "")
    .replace(/(\sid="|href="#|url\((?:["']|&quot;)?#)([^"')&]+)/g, (match, before: string, id: string) => ids.has(id) ? `${before}${name}-${id}` : match)
  return { attributes, body }
}

function drawing(name: string, dark: boolean): Drawing | undefined {
  if (Object.hasOwn(hugeicons, name)) return {
    attributes: ` viewBox="0 0 24 24" fill="none"`,
    body: hugeicons[name].map(([tag, attributes]) => `<${tag}${attributeMarkup(attributes)}/>`).join(""),
  }
  const agent = Object.hasOwn(agentLogoAliases, name) ? agentLogoAliases[name] : name
  if (Object.hasOwn(rawAgentSvgs, agent)) return logoDrawing(agent, rawAgentSvgs[agent])
  if (!Object.hasOwn(agentSvglLogos, agent)) return
  const [Light, Dark] = agentSvglLogos[agent]
  return logoDrawing(agent, elementMarkup({ type: (dark && Dark) || Light, props: {} }))
}

/**
 * Draws each `<svg data-icon="name"></svg>` in sanitized mockup markup. The sanitizer removes `<use>`, so the markup only
 * names an icon and Helios supplies the drawing afterwards.
 */
export function drawMockupIcons(html: string, dark: boolean) {
  return html.replace(/<svg\b([^>]*\sdata-icon="([a-z0-9-]+)"[^>]*)>\s*<\/svg>/g, (placeholder, own: string, name: string) => {
    const icon = drawing(name, dark)
    return icon ? `<svg${icon.attributes}${own}>${icon.body}</svg>` : placeholder
  })
}
