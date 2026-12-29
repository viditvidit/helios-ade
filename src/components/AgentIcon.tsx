import type { ComponentType, SVGProps } from "react"
import {
  AMP, CodexDark, CodexLight, CursorDark, CursorLight, Gemini, GitHubCopilotDark, GitHubCopilotLight,
  IBM, JetBrainsColorful, KiloCodeDark, KiloCodeLight, Kimi, Meta, MistralAI,
  OpenClaw, OpenCodeDark, OpenCodeLight, QwenDark, QwenLight, Warp,
} from "@ridemountainpig/svgl-react"
import antigravity from "@/assets/antigravity.svg?no-inline"
import claude from "@/assets/claude-code.svg?no-inline"
import auggie from "@/assets/auggie-acp.svg?no-inline"
import goose from "@/assets/goose-acp.svg?no-inline"
import kiro from "@/assets/kiro-acp.svg?no-inline"
import devin from "@/assets/devin-acp.svg?no-inline"
import cline from "@/assets/cline-acp.svg?no-inline"
import deepagents from "@/assets/deepagents-acp.svg?no-inline"
import factoryDroid from "@/assets/factory-droid-acp.svg?no-inline"
import type { ProviderKind } from "@/shared/runtime"

export type AgentSvglLogo = ComponentType<SVGProps<SVGSVGElement>>
export const agentSvglLogos: Record<string, readonly [AgentSvglLogo, AgentSvglLogo?]> = {
  codex: [CodexLight, CodexDark],
  cursor: [CursorLight, CursorDark],
  opencode: [OpenCodeLight, OpenCodeDark],
  copilot: [GitHubCopilotLight, GitHubCopilotDark],
  gemini: [Gemini],
  kilo: [KiloCodeLight, KiloCodeDark],
  qwen: [QwenLight, QwenDark],
  vibe: [MistralAI],
  kimi: [Kimi],
  bob: [IBM],
  muse: [Meta],
  junie: [JetBrainsColorful],
  openclaw: [OpenClaw],
  warp: [Warp],
  amp: [AMP],
}

// Standalone image assets keep filter/clip IDs isolated per icon document.
const imageLogos: Record<string, string> = { antigravity, claude, devin, kiro }
// These product marks come from the ACP Registry and follow the current text color.
const registryLogos: Record<string, string> = { auggie, goose, cline, deepagents, "factory-droid": factoryDroid }
export const agentLogoAliases: Record<string, string> = {
  "agy": "antigravity",
  "amp-acp": "amp",
  "antigravity-acp": "antigravity",
  "claude-acp": "claude",
  "claude-agent-acp": "claude",
  "claude-code": "claude",
  "codex-acp": "codex",
  "cursor-acp": "cursor",
  "cursor-agent": "cursor",
  "gemini-cli": "gemini",
  "github-copilot": "copilot",
  "github-copilot-cli": "copilot",
  "kilo-code": "kilo",
  "kilocode": "kilo",
  "kimi-cli": "kimi",
  "kiro-cli": "kiro",
  "mistral-vibe": "vibe",
  "muse-code": "muse",
  "opencode-v2": "opencode",
  "qwen-code": "qwen",
  "vibe-acp": "vibe",
}

export function AgentIcon({ agent, identity, fallback, compact = false, size: customSize }: {
  agent: ProviderKind | "opencode"; identity?: string; fallback?: string; compact?: boolean; size?: number
}) {
  const key = agent === "acp" ? identity?.split(/[/\\]/).at(-1)?.toLowerCase().replace(/\.exe$/, "").replaceAll(" ", "-") ?? "" : agent
  const brand = Object.hasOwn(agentLogoAliases, key) ? agentLogoAliases[key] : key
  const [Light, Dark] = Object.hasOwn(agentSvglLogos, brand) ? agentSvglLogos[brand] : []
  const registryLogo = Object.hasOwn(registryLogos, brand) ? registryLogos[brand] : undefined
  const imageLogo = Object.hasOwn(imageLogos, brand) ? imageLogos[brand] : undefined
  if (!Light && !registryLogo && !imageLogo && !fallback) return null

  const size = customSize ?? (compact ? 20 : 24)
  return <span className={`flex shrink-0 items-center justify-center ${compact ? "size-5" : "size-9"}`}
    aria-hidden="true" style={customSize ? { width: size, height: size } : undefined}>
    {Light ? <>
      <Light width={size} height={size} focusable="false" className={Dark ? "shrink-0 dark:hidden" : "shrink-0"} style={{ width: size, height: size }} />
      {Dark && <Dark width={size} height={size} focusable="false" className="hidden shrink-0 dark:block" style={{ width: size, height: size }} />}
    </> : registryLogo ? <span className="block shrink-0 bg-current" style={{ width: size, height: size, mask: `url(${registryLogo}) center / contain no-repeat` }} />
      : imageLogo ? <img src={imageLogo} alt="" width={size} height={size} draggable={false} className="object-contain" />
      : <span className="text-[10px] font-medium leading-none">{fallback}</span>}
  </span>
}
