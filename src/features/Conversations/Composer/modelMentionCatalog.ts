import { createContext } from "react"
import type { Model } from "@/shared/runner"

/** Models known to the desktop, so `@model:` pills show the model's name and agent in drafts and sent messages. */
export const ModelMentionCatalog = createContext<readonly Model[]>([])
