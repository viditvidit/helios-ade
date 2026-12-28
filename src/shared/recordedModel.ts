export function recordedModelName(modelId?: string, catalogName?: string) {
  const name = (catalogName ?? modelId?.replace(/^[^/]+\//, ""))?.replace(/(?:\[[\w.-]+=[^\]\n]+\])+$/, "")
  if (catalogName || !name) return name
  const claude = /^claude-(opus|sonnet|haiku)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(name)
  if (!claude) return name
  const [, family, major, minor] = claude
  return `${family[0].toUpperCase()}${family.slice(1)} ${[major, minor].filter(Boolean).join(".")}`
}

const reasoningSuffix = /(?:\s*\((?:extra\s+high|xhigh|high|medium|low|minimal|none|thinking|max)\)|[\s-]+(?:extra\s+high|xhigh|high|medium|low|minimal|none|thinking|max))+$/i

/** Drops trailing reasoning labels (e.g. "(High)", "Medium", "-thinking") so sidebar rows show only the model name. */
export function modelNameWithoutReasoning(name?: string) {
  const stripped = name?.trim().replace(reasoningSuffix, "").trim()
  return stripped || name?.trim() || undefined
}
