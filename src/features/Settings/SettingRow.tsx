import type { ReactNode } from "react"
import { Field, FieldContent, FieldDescription, FieldLabel, FieldTitle } from "@/components/ui/field"

export function SettingRow({ id, title, description, children }: { id?: string; title: string; description?: string; children: ReactNode }) {
  return <Field orientation="horizontal" className="settings-row">
    <FieldContent>
      {id ? <FieldLabel htmlFor={id}>{title}</FieldLabel> : <FieldTitle>{title}</FieldTitle>}
      {description && <FieldDescription>{description}</FieldDescription>}
    </FieldContent>
    <div className="settings-control">{children}</div>
  </Field>
}
