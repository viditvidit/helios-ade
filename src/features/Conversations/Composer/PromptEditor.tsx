import type { ComponentProps, RefObject } from "react"
import { MarkdownEditor, composerArrow } from "@/components/MarkdownEditor"
import { PromptTokenLabel } from "./PromptTokenLabel"
import { promptTokens } from "./promptTokens"
import { useComposerSpelling } from "./useComposerSpelling"

export { composerArrow }

type Props = Pick<ComponentProps<"div">, "aria-label" | "aria-controls" | "aria-activedescendant" | "onBlur" | "onKeyDown"> & {
  field: RefObject<HTMLDivElement | null>
  nextCaret: RefObject<number | null>
  value: string
  change: (value: string) => void
  track: (position?: number) => void
  onSelection?: (range: { start: number; end: number }) => void
  skillNames?: readonly string[]
  computerName?: (id: string) => string | undefined
  placeholder?: string
  autoFocus?: boolean
  readOnly?: boolean
  onPasteFiles?: (files: File[]) => void
}

const composerClass =
  "block min-h-[45px] max-h-[27vh] w-full overflow-y-auto rounded-t-[17px] rounded-b-[5px] px-3 pt-2 pb-[3px] text-[length:14px] whitespace-pre-wrap wrap-anywhere focus:outline-none data-empty:before:pointer-events-none data-empty:before:text-[color-mix(in_srgb,var(--muted-foreground)_82%,var(--card))] data-empty:before:content-[attr(data-placeholder)]"

export function PromptEditor({ skillNames, computerName, value, ...props }: Props) {
  const tokens = promptTokens(value, skillNames)
  const nativeSpelling = useComposerSpelling(props.field, props.readOnly ? "" : value, skillNames)
  return <MarkdownEditor {...props} value={value} className={composerClass} plainInput nativeSpelling={nativeSpelling}
    tokens={tokens} tokenDeps={skillNames}
    skipToken={(mention, caret) =>
      caret === mention.start + mention.token.length && (
        mention.kind !== "command" && mention.token.startsWith("/") && !mention.token.startsWith("/$") && caret === value.length ||
        mention.token.startsWith("@file:") || mention.token.startsWith("@folder:")
      )}
    renderToken={(mention) => <PromptTokenLabel mention={mention} computerName={computerName} />} />
}
