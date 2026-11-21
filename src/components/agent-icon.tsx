import codex from "@/assets/codex.svg?no-inline"
import codexDark from "@/assets/codex-dark.svg?no-inline"
import cursor from "@/assets/cursor.svg?no-inline"
import cursorDark from "@/assets/cursor-dark.svg?no-inline"
import antigravity from "@/assets/antigravity.svg?no-inline"
import opencode from "@/assets/opencode.svg?no-inline"
import opencodeDark from "@/assets/opencode-dark.svg?no-inline"

const icons = {
  codex: [codex, codexDark],
  cursor: [cursor, cursorDark],
  antigravity: [antigravity, antigravity],
  opencode: [opencode, opencodeDark],
} as const

export function AgentIcon({ agent, compact = false }: { agent: keyof typeof icons; compact?: boolean }) {
  const [light, dark] = icons[agent]
  const size = compact ? 20 : 24
  return <span className={`flex shrink-0 items-center justify-center ${compact ? "size-5" : "size-9"}`} aria-hidden="true">
    <img src={light} alt="" width={size} height={size} draggable={false} className="object-contain dark:hidden" />
    <img src={dark} alt="" width={size} height={size} draggable={false} className="hidden object-contain dark:block" />
  </span>
}
