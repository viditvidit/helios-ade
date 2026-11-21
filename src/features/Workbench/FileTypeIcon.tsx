import { File01Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { usePreferences } from "@/shared/PreferencesProvider"

const logos = import.meta.glob<string>("../../assets/svgl/*.svg", { eager: true, import: "default", query: "?no-inline" })

export type FileType = { name: string; grammar?: string; icon?: string; darkIcon?: string }

const javascript = { name: "JavaScript", grammar: "javascript", icon: "javascript" }
const typescript = { name: "TypeScript", grammar: "typescript", icon: "typescript" }
const markdown = { name: "Markdown", grammar: "markdown", icon: "markdown-light", darkIcon: "markdown-dark" }
const json = { name: "JSON", grammar: "json", icon: "json" }
const shell = { name: "Shell", grammar: "bash" }
const yaml = { name: "YAML", grammar: "yaml" }
const html = { name: "HTML", grammar: "xml", icon: "html5" }

const byExtension: Record<string, FileType> = {
  js: javascript, mjs: javascript, cjs: javascript,
  ts: typescript, mts: typescript, cts: typescript,
  jsx: { ...javascript, name: "JSX", icon: "react_light", darkIcon: "react_dark" },
  tsx: { ...typescript, name: "TSX", icon: "react_light", darkIcon: "react_dark" },
  md: markdown, mdx: markdown, markdown,
  json, jsonc: { ...json, name: "JSONC" },
  py: { name: "Python", grammar: "python", icon: "python" },
  rs: { name: "Rust", grammar: "rust", icon: "rust", darkIcon: "rust_dark" },
  css: { name: "CSS", grammar: "css", icon: "css_old" },
  scss: { name: "SCSS", grammar: "scss", icon: "css_old" },
  html, htm: html,
  xml: { name: "XML", grammar: "xml" },
  svg: { name: "SVG", grammar: "xml" },
  vue: { name: "Vue", grammar: "xml", icon: "vue" },
  svelte: { name: "Svelte", grammar: "xml", icon: "svelte" },
  toml: { name: "TOML", grammar: "ini" },
  ini: { name: "INI", grammar: "ini" },
  yaml, yml: yaml,
  sh: shell, bash: shell, zsh: shell,
  sql: { name: "SQL", grammar: "sql" },
  go: { name: "Go", grammar: "go" },
  rb: { name: "Ruby", grammar: "ruby" },
  java: { name: "Java", grammar: "java" },
  kt: { name: "Kotlin", grammar: "kotlin" },
  swift: { name: "Swift", grammar: "swift" },
  c: { name: "C", grammar: "c" },
  cpp: { name: "C++", grammar: "cpp" },
  diff: { name: "Diff", grammar: "diff" },
}

export function fileName(path: string) {
  return path.slice(path.lastIndexOf("/") + 1)
}

export function fileType(path: string): FileType {
  const name = fileName(path).toLowerCase()
  if (name === "dockerfile" || name.startsWith("dockerfile.")) return { name: "Dockerfile", grammar: "dockerfile", icon: "docker" }
  if ([".gitignore", ".bashrc", ".zshrc", ".env"].includes(name) || name.startsWith(".env.")) return shell
  const extension = name.slice(name.lastIndexOf(".") + 1)
  return Object.hasOwn(byExtension, extension) ? byExtension[extension] : { name: "Plain text" }
}

export function FileTypeIcon({ path }: { path: string }) {
  const { dark } = usePreferences()
  const type = fileType(path)
  const icon = (dark && type.darkIcon) || type.icon
  const src = icon && logos[`../../assets/svgl/${icon}.svg`]
  return src
    ? <img className="file-type-icon" width={14} height={14} src={src} alt="" draggable={false} />
    : <Icon icon={File01Icon} className="file-type-icon text-muted-foreground" size={14} />
}
