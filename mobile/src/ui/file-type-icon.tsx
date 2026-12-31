import { File01Icon, FileSpreadsheetIcon, Pdf01Icon, Ppt01Icon, Xls01Icon } from "@hugeicons/core-free-icons"
import { memo } from "react"
import { useColorScheme, View } from "react-native"
import { SvgXml } from "react-native-svg"
import { fileTypeLogos } from "./file-type-logos"
import { Icon } from "./icon"

const extensionKey: Record<string, string> = {
  js: "js", mjs: "js", cjs: "js",
  ts: "ts", mts: "ts", cts: "ts",
  jsx: "react", tsx: "react",
  md: "md", mdx: "md", markdown: "md",
  json: "json", jsonc: "json",
  py: "py", ipynb: "py",
  rs: "rs",
  css: "css", scss: "sass", sass: "sass",
  html: "html", htm: "html",
  svg: "svg",
  vue: "vue", svelte: "svelte",
  env: "env",
  sh: "sh", bash: "sh", zsh: "sh",
  go: "go", rb: "rb", java: "java", kt: "kt", swift: "swift",
  c: "c", cpp: "cpp", r: "r",
}

function logoKeyForPath(path: string): string | undefined {
  const clean = path.replace(/(?::\d+(?::\d+)?|#L\d+(?:-L\d+)?)$/, "")
  const name = clean.slice(clean.lastIndexOf("/") + 1).toLowerCase()
  if (name === "dockerfile" || name.startsWith("dockerfile.")) return "docker"
  if (name === ".env" || name.startsWith(".env.")) return "env"
  if (name === ".rprofile") return "r"
  if (name === ".gitignore") return "git"
  if (name === ".bashrc" || name === ".zshrc") return "sh"
  const dot = name.lastIndexOf(".")
  const ext = dot > 0 ? name.slice(dot + 1) : ""
  return Object.hasOwn(extensionKey, ext) ? extensionKey[ext] : undefined
}

export const FileTypeIcon = memo(function FileTypeIcon({ path, size = 15 }: { path: string; size?: number }) {
  const dark = useColorScheme() === "dark"
  const key = logoKeyForPath(path)
  const pair = key && Object.hasOwn(fileTypeLogos, key) ? fileTypeLogos[key] : undefined
  if (pair) {
    const xml = dark && pair[1] ? pair[1] : pair[0]
    return (
      <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
        <SvgXml xml={xml} width={size} height={size} />
      </View>
    )
  }
  const lower = path.toLowerCase()
  const glyph = lower.endsWith(".pdf") ? Pdf01Icon
    : lower.endsWith(".xlsx") ? Xls01Icon
    : lower.endsWith(".pptx") ? Ppt01Icon
    : lower.endsWith(".csv") || lower.endsWith(".tsv") ? FileSpreadsheetIcon
    : File01Icon
  return <Icon icon={glyph} size={size} color="muted" />
})
