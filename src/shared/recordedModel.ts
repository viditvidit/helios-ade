export function recordedModelName(modelId?: string, catalogName?: string) {
  const name = (catalogName ?? modelId?.replace(/^[^/]+\//, ""))?.replace(/(?:\[[\w.-]+=[^\]\n]+\])+$/, "")
  if (catalogName || !name) return name
  const claude = /^claude-(opus|sonnet|haiku)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(name)
  if (!claude) return name
  const [, family, major, minor] = claude
  return `${family[0].toUpperCase()}${family.slice(1)} ${[major, minor].filter(Boolean).join(".")}`
}
