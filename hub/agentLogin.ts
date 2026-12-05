import type { AgentLogin, ProviderKind } from "../src/shared/runtime.ts"

const origins: Record<ProviderKind, string[]> = {
  codex: ["https://auth.openai.com"],
  cursor: ["https://cursor.com", "https://www.cursor.com", "https://cursor.sh"],
  antigravity: ["https://accounts.google.com"],
  claude: [],
  acp: [],
}

export function loginCallback(kind: ProviderKind, login: AgentLogin) {
  if (!login.verificationUrl) return
  const url = new URL(login.verificationUrl)
  if (url.username || url.password || (kind === "acp" ? url.protocol !== "https:" : !origins[kind].includes(url.origin))) throw new Error("The agent returned an unexpected sign-in address")
  if (!login.loopback) return
  const callback = new URL(url.searchParams.get("redirect_uri") ?? "")
  const path = kind === "codex" ? "/auth/callback" : "/"
  if (callback.protocol !== "http:" || callback.hostname !== "127.0.0.1" || callback.username || callback.password ||
    !callback.port || (kind !== "acp" && callback.pathname !== path) || callback.search || callback.hash || !url.searchParams.get("state")) {
    throw new Error("The agent returned an unexpected sign-in callback")
  }
  return Number(callback.port)
}
