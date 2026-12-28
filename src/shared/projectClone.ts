export const projectCopyExclusions = [
  ".git",
  ".helios",
  ".env",
  ".env.*",
  ".ssh",
  "node_modules",
  ".venv",
  "__pycache__",
  ".DS_Store",
] as const

// Repository addresses for cloning a new project: HTTPS or SSH without credentials, or GitHub `owner/repo`.
const network = /^(?:https:\/\/[\w.-]+(?::\d+)?\/|ssh:\/\/(?:[\w.-]+@)?[\w.-]+(?::\d+)?\/|[\w.-]+@[\w.-]+:)[\w./~-]+$/

export function repositoryAddress(input: string) {
  const value = input.trim()
  return /^[\w.-]+\/[\w.-]+$/.test(value) ? `https://github.com/${value}.git` : value
}

export const validRepositoryAddress = (input: string) => network.test(repositoryAddress(input))

/** The folder name `git clone` would choose, or "" when the address names none. */
export function repositoryName(input: string) {
  const name = repositoryAddress(input).replace(/\/+$/, "").split(/[/:]/).pop()?.replace(/\.git$/, "") ?? ""
  return /^[\w.-]+$/.test(name) && name !== "." && name !== ".." ? name : ""
}
