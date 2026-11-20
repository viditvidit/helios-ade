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

export function AgentIcon({ agent }: { agent: keyof typeof icons }) {
  const [light, dark] = icons[agent]
  return <span className="flex size-9 shrink-0 items-center justify-center" aria-hidden="true">
    <img src={light} alt="" width={24} height={24} className="size-6 object-contain dark:hidden" />
    <img src={dark} alt="" width={24} height={24} className="hidden size-6 object-contain dark:block" />
  </span>
}
