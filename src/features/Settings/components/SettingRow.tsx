import type { ReactNode } from "react"
import { Field, FieldContent, FieldDescription, FieldLabel, FieldTitle } from "@/components/ui/field"

export function SettingRow({ id, title, description, children }: { id?: string; title: ReactNode; description?: string; children: ReactNode }) {
  return <Field data-setting-row orientation="horizontal" className="min-h-16 items-center gap-4 px-4 py-3 transition-colors duration-700 data-search-hit:bg-[color-mix(in_srgb,#4f7bc8_13%,transparent)] data-search-hit:duration-150 [&+[data-setting-row]]:border-t @max-[440px]:flex-col @max-[440px]:items-stretch @max-[440px]:gap-1.5">
    <FieldContent className="min-w-0">
      {id ? <FieldLabel htmlFor={id}>{title}</FieldLabel> : <FieldTitle>{title}</FieldTitle>}
      {description && <FieldDescription className="max-w-[42ch]">{description}</FieldDescription>}
    </FieldContent>
    <div className="flex max-w-[49%] shrink-0 items-center justify-end self-center @max-[440px]:max-w-full @max-[440px]:justify-start @max-[440px]:self-start">{children}</div>
  </Field>
}
