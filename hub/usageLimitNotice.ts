/**
 * Recognizes a provider rejecting a turn because the account reached a usage or rate limit, such as
 * Claude Code's "You've hit your 5-hour limit", Cursor's `PRO_USER_USAGE_LIMIT`, or Antigravity's `RESOURCE_EXHAUSTED`.
 * Helios ends such a turn with the provider's notice as its reply instead of recording a failure.
 */
const limitPattern = /hit your [^\n]*limit|usage[ _-]?limit|rate[ _-]?limit|RESOURCE_EXHAUSTED|quota|out of (?:credits|usage)/i

export function usageLimitNotice(error: unknown) {
  const message = (error instanceof Error ? error.message : String(error)).replace(/^(?:Error: )?(?:Internal error: )?/, "").trim()
  const data = error && typeof error === "object" && "data" in error && error.data !== undefined ? JSON.stringify(error.data) : ""
  if (limitPattern.test(message)) return message.split("\n")[0]
  return limitPattern.test(data) ? "The account reached its usage limit." : undefined
}
