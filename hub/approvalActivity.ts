import { codexPermissionRequest, itemParts, type Approval } from "../src/shared/runtime.ts"
import { acpPermissionSummary, approvalFields, isAcpPermission } from "../src/shared/approvalDetails.ts"
import type { StoredRun } from "./orchestrationStore.ts"
import { record } from "./acp.ts"

const commandDecisions: Record<string, string> = {
  accept: "Allow once", acceptForSession: "Allow for this session", decline: "Decline", cancel: "Cancel turn",
}

export function commandApprovalChoices(fields: Record<string, unknown>) {
  const offered = Array.isArray(fields.availableDecisions) ? fields.availableDecisions : [
    "cancel", "decline", "accept", ...(Array.isArray(fields.proposedExecpolicyAmendment) ? [
      { acceptWithExecpolicyAmendment: { execpolicy_amendment: fields.proposedExecpolicyAmendment } },
    ] : []),
    ...(Array.isArray(fields.proposedNetworkPolicyAmendments) ? fields.proposedNetworkPolicyAmendments.map(rule =>
      ({ applyNetworkPolicyAmendment: { network_policy_amendment: rule } })) : []),
  ]
  return offered.flatMap((decision, index) => {
    if (typeof decision === "string") return Object.hasOwn(commandDecisions, decision)
      ? [{ id: decision, label: commandDecisions[decision], decision }] : []
    const rule = record(record(decision).acceptWithExecpolicyAmendment).execpolicy_amendment
    const network = record(record(record(decision).applyNetworkPolicyAmendment).network_policy_amendment)
    const label = Array.isArray(rule) && rule.every(value => typeof value === "string")
      ? `Always allow prefix ${JSON.stringify(rule)}`
      : typeof network.host === "string" && ["allow", "deny"].includes(String(network.action))
        ? `${network.action === "allow" ? "Always allow" : "Always deny"} network access to ${network.host}` : undefined
    return label ? [{ id: `rule-${index}`, label, decision }] : []
  })
}

function requestSummary(approval: Approval) {
  if (approval.method === "cursor/create_plan") return "Cursor plan"
  const fields = approvalFields(approval.details)
  if (isAcpPermission(approval)) {
    const { action, command, cwd, paths } = acpPermissionSummary(approval, fields)
    return [action, command, cwd, ...paths, fields.reason].filter(value => typeof value === "string" && value).join("\n")
  }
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
