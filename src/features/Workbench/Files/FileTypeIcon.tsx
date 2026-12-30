import { File01Icon, FileSpreadsheetIcon, Pdf01Icon, Ppt01Icon, Xls01Icon } from "@hugeicons/core-free-icons"
import {
  BashDark, BashLight, C, CPlusPlus, CSS, Docker, Dotenv, Git, GoDark, GoLight, HTML5, Java, JavaScript, JSON, Kotlin,
  MarkdownDark, MarkdownLight, Python, RDark, RLight, ReactDark, ReactLight, Ruby, RustDark, RustLight, Sass, Svelte, SVG, Swift, TypeScript, Vue,
} from "@ridemountainpig/svgl-react"
import type { ComponentType, SVGProps } from "react"
import { cn } from "@/lib/utils"
import { Icon } from "@/components/ui/icon"
import { usePreference } from "@/shared/PreferencesProvider"

type FileLogo = ComponentType<SVGProps<SVGSVGElement>>
export type FileType = { name: string; grammar?: string; icon?: FileLogo; darkIcon?: FileLogo }

const javascript = { name: "JavaScript", grammar: "javascript", icon: JavaScript }
const typescript = { name: "TypeScript", grammar: "typescript", icon: TypeScript }
const markdown = { name: "Markdown", grammar: "markdown", icon: MarkdownLight, darkIcon: MarkdownDark }
const json = { name: "JSON", grammar: "json", icon: JSON }
const shell = { name: "Shell", grammar: "bash", icon: BashLight, darkIcon: BashDark }
const dotenv = { name: "Dotenv", grammar: "bash", icon: Dotenv }
const r = { name: "R", grammar: "r", icon: RLight, darkIcon: RDark }
const yaml = { name: "YAML", grammar: "yaml" }
const html = { name: "HTML", grammar: "xml", icon: HTML5 }

const byExtension: Record<string, FileType> = {
  js: javascript, mjs: javascript, cjs: javascript,
  ts: typescript, mts: typescript, cts: typescript,
  jsx: { ...javascript, name: "JSX", icon: ReactLight, darkIcon: ReactDark },
  tsx: { ...typescript, name: "TSX", icon: ReactLight, darkIcon: ReactDark },
  md: markdown, mdx: markdown, markdown,
  json, jsonc: { ...json, name: "JSONC" },
  py: { name: "Python", grammar: "python", icon: Python },
  ipynb: { name: "Jupyter notebook", grammar: "json", icon: Python },
  pdf: { name: "PDF" },
  csv: { name: "CSV" },
  tsv: { name: "TSV" },
  xlsx: { name: "Excel workbook" },
  pptx: { name: "PowerPoint presentation" },
  r,
  rs: { name: "Rust", grammar: "rust", icon: RustLight, darkIcon: RustDark },
  css: { name: "CSS", grammar: "css", icon: CSS },
  scss: { name: "SCSS", grammar: "scss", icon: Sass },
  sass: { name: "Sass", icon: Sass },
  html, htm: html,
  xml: { name: "XML", grammar: "xml" },
  svg: { name: "SVG", grammar: "xml", icon: SVG },
  vue: { name: "Vue", grammar: "xml", icon: Vue },
  svelte: { name: "Svelte", grammar: "xml", icon: Svelte },
  toml: { name: "TOML", grammar: "ini" },
  ini: { name: "INI", grammar: "ini" },
  yaml, yml: yaml,
  env: dotenv,
  sh: shell, bash: shell, zsh: shell,
  sql: { name: "SQL", grammar: "sql" },
  go: { name: "Go", grammar: "go", icon: GoLight, darkIcon: GoDark },
  rb: { name: "Ruby", grammar: "ruby", icon: Ruby },
  java: { name: "Java", grammar: "java", icon: Java },
  kt: { name: "Kotlin", grammar: "kotlin", icon: Kotlin },
  swift: { name: "Swift", grammar: "swift", icon: Swift },
  c: { name: "C", grammar: "c", icon: C },
  cpp: { name: "C++", grammar: "cpp", icon: CPlusPlus },
  diff: { name: "Diff", grammar: "diff" },
}

export function fileName(path: string) {
  return path.slice(path.lastIndexOf("/") + 1)
}

export function fileType(path: string): FileType {
  const name = fileName(path).toLowerCase()
  if (name === "dockerfile" || name.startsWith("dockerfile.")) return { name: "Dockerfile", grammar: "dockerfile", icon: Docker }
  if (name === ".env" || name.startsWith(".env.")) return dotenv
  if (name === ".rprofile") return r
  if (name === ".gitignore") return { name: "Git ignore", grammar: "bash", icon: Git }
  if (name === ".bashrc" || name === ".zshrc") return shell
  const dot = name.lastIndexOf(".")
  const extension = dot > 0 ? name.slice(dot + 1) : ""
  return Object.hasOwn(byExtension, extension) ? byExtension[extension] : { name: "Plain text" }
}

export function FileTypeIcon({ path }: { path: string }) {
  const dark = usePreference(state => state.dark)
  const type = fileType(path)
  const Logo = (dark && type.darkIcon) || type.icon
  const glyph = type.name === "PDF" ? Pdf01Icon : type.name === "Excel workbook" ? Xls01Icon : type.name === "PowerPoint presentation" ? Ppt01Icon
    : type.name === "CSV" || type.name === "TSV" ? FileSpreadsheetIcon : File01Icon
  return Logo
    ? <Logo className="size-3.5 shrink-0 object-contain" width={14} height={14} aria-hidden="true" focusable="false" />
    : <Icon icon={glyph} className="size-3.5 shrink-0 object-contain text-muted-foreground" size={14} />
}

/** Keeps a path on one line, truncating middle directory segments so the start of the path and filename stay visible. */
export function FilePath({ path, id, className, mutedDir = false }: {
  path: string; id?: string; className?: string; mutedDir?: boolean
}) {
  const slash = path.lastIndexOf("/")
  const dir = slash > 0 ? path.slice(0, slash) : ""
  const name = slash > 0 ? path.slice(slash + 1) : path
  return <bdi dir="ltr" id={id} title={path} className={cn("flex min-w-0 items-baseline whitespace-nowrap", className)}>
    {dir && <span className={cn("min-w-0 truncate", mutedDir && "text-muted-foreground")}>{dir}</span>}
    <span className="max-w-full min-w-0 shrink-0 truncate">{dir && <span className={mutedDir ? "text-muted-foreground" : undefined}>/</span>}{name}</span>
  </bdi>
}
