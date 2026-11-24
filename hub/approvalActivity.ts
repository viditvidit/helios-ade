import { codexPermissionRequest, itemParts, type Approval } from "../src/shared/runtime.ts"
import type { StoredRun } from "./orchestrationStore.ts"
import { record } from "./acp.ts"

function requestSummary(approval: Approval) {
  if (approval.method === "cursor/create_plan") return "Cursor plan"
  const fields = record(JSON.parse(approval.details || "{}"))
  const access = fields.permissions ?? fields.additionalPermissions
  return [fields.command ?? fields.title, fields.cwd, fields.grantRoot, fields.reason, access && JSON.stringify(access, null, 2)]
    .filter(value => typeof value === "string" && value).join("\n")
}

// Keep the request at its original position as the provider receives the user's decision.
export function recordApprovalActivity(run: StoredRun, approval: Approval, status: string) {
  if (approval.questions) return
  const id = `approval:${approval.id}`
  const item = run.items.find(item => item.id === id)
  if (item) item.status = status
  else run.items.push({
    id, type: "approval", status, tool: approval.method === codexPermissionRequest ? "Permission request" : "Approval request",
    aggregatedOutput: requestSummary(approval),
  })
  run.turn.parts = itemParts(run.items)
}
