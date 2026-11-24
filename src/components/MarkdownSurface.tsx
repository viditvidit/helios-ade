import type { ComponentProps, Ref } from "react"
import { cn } from "@/lib/utils"
import styles from "./MarkdownSurface.module.css"

export function MarkdownSurface({ as = "div", ref, className, ...props }: Omit<ComponentProps<"div">, "ref"> & {
  as?: "article" | "div"
  ref?: Ref<HTMLElement>
}) {
  const surface = cn(styles.markdown, className)
  return as === "article" ? <article {...props} data-document ref={ref} className={surface} /> : <div {...props} className={surface} />
}
