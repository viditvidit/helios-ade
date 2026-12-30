import { recordedModelName } from "@helios/shared/recordedModel"
import type { Model } from "@/hub"

function modelSlug(modelId?: string): string | undefined {
  if (!modelId) return undefined
  const slash = modelId.indexOf("/")
  const raw = slash >= 0 ? modelId.slice(slash + 1) : modelId
  return raw.replace(/(?:\[[\w.-]+=[^\]\n]+\])+$/, "").trim() || undefined
}

/** Finds a catalog model by exact ID first, then by trailing slug (handles renamed or re-added accounts). */
export function resolveModel(models: readonly Model[], modelId?: string): Model | undefined {
  if (!modelId) return undefined
  const exact = models.find(item => item.id === modelId)
  if (exact) return exact
  const slug = modelSlug(modelId)
  if (!slug) return undefined
  return models.find(item => modelSlug(item.id) === slug)
}

function titleToken(token: string): string {
  const lower = token.toLowerCase()
  if (lower === "gpt") return "GPT"
  if (lower === "codex") return "Codex"
  if (lower === "gemini") return "Gemini"
  if (lower === "claude") return "Claude"
  if (lower === "opus") return "Opus"
  if (lower === "sonnet") return "Sonnet"
  if (lower === "haiku") return "Haiku"
  if (lower === "pro") return "Pro"
  if (lower === "flash") return "Flash"
  if (lower === "lite") return "Lite"
  if (lower === "mini") return "mini"
  if (lower === "nano") return "nano"
  if (lower === "spark") return "Spark"
  if (lower === "max") return "Max"
  if (lower === "thinking") return "Thinking"
  if (lower === "preview") return "Preview"
  if (lower === "composer") return "Composer"
  if (/^\d/.test(token)) return token
  return token.charAt(0).toUpperCase() + token.slice(1)
}

/** Formats a raw model slug into a readable desktop-style name when the catalog entry is unavailable. */
export function formatModelName(modelId?: string, catalogModel?: Model): string | undefined {
  if (catalogModel?.name) return recordedModelName(modelId, catalogModel.name)
  const recorded = recordedModelName(modelId)
  if (!recorded) return undefined
  // Already human-formatted (e.g. "Opus 4.6" from recordedModelName or a saved display name).
  if (recorded.includes(" ")) return recorded

  // GPT models: "gpt-5.3-codex" -> "GPT-5.3 Codex", "gpt-5.4" -> "GPT-5.4", "gpt-4o-mini" -> "GPT-4o mini"
  const gpt = /^gpt-(\d+(?:\.\d+)?[a-z]?)(?:-(.+))?$/i.exec(recorded)
  if (gpt) {
    const rest = gpt[2] ? gpt[2].split("-").map(titleToken).join(" ") : ""
    return rest ? `GPT-${gpt[1]} ${rest}` : `GPT-${gpt[1]}`
  }

  // Gemini models: "gemini-2.5-pro" -> "Gemini 2.5 Pro"
  const gemini = /^gemini-(.+)$/i.exec(recorded)
  if (gemini) {
    return `Gemini ${gemini[1].split("-").map(titleToken).join(" ")}`
  }

  // Short Claude/Cursor aliases: "sonnet-4.5" -> "Sonnet 4.5", "composer-1.5" -> "Composer 1.5"
  const family = /^(opus|sonnet|haiku|composer|codex)-(.+)$/i.exec(recorded)
  if (family) {
    return `${titleToken(family[1])} ${family[2].split("-").map(titleToken).join(" ")}`
  }

  // OpenAI reasoning models like "o3", "o4-mini" stay as-is.
  if (/^o\d(?:-[a-z]+)?$/i.test(recorded)) return recorded

  return recorded
}
