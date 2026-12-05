import codex from "@/assets/codex.svg?no-inline"
import codexDark from "@/assets/codex-dark.svg?no-inline"
import cursor from "@/assets/cursor.svg?no-inline"
import cursorDark from "@/assets/cursor-dark.svg?no-inline"
import antigravity from "@/assets/antigravity.svg?no-inline"
import claude from "@/assets/claude-code.svg?no-inline"
import opencode from "@/assets/opencode.svg?no-inline"
import opencodeDark from "@/assets/opencode-dark.svg?no-inline"

const icons = {
  codex: [codex, codexDark],
  cursor: [cursor, cursorDark],
  antigravity: [antigravity, antigravity],
  claude: [claude, claude],
  opencode: [opencode, opencodeDark],
} as const

export function AgentIcon({ agent, compact = false, size: customSize }: { agent: keyof typeof icons; compact?: boolean; size?: number }) {
  const [light, dark] = icons[agent]
  const size = customSize ?? (compact ? 20 : 24)
  return <span className={`flex shrink-0 items-center justify-center ${compact ? "size-5" : "size-9"}`} aria-hidden="true" style={customSize ? { width: customSize, height: customSize } : undefined}>
    <img src={light} alt="" width={size} height={size} draggable={false} className="object-contain dark:hidden" />
    <img src={dark} alt="" width={size} height={size} draggable={false} className="hidden object-contain dark:block" />
  </span>
}
