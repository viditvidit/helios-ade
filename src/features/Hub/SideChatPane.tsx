import { AssistantWorkspace } from "@/features/Conversations"
import { useContext, useState, type ComponentProps } from "react"
import { MessageFiles } from "@/features/Conversations/MessageText"
import { ProjectRoots } from "@/features/Workbench/projectRoots"
import { WorkspaceAccessContext, useWorkspaceAccess } from "./workspaceAccess"
import type { DelegationView } from "@/shared/delegation"
import { ComputerIcon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { WorkspaceBranch } from "@/components/WorkspaceBranch"
import { useSourceChat } from "./useSourceChat"
import { Button } from "@/components/ui/button"

type Props = Pick<ComponentProps<typeof AssistantWorkspace>, "session" | "directory" | "computer" | "runner" | "running" | "updatingFiles" | "runtimeRequests" | "changeCount" | "reviewChanges" | "edit" | "editFrom" | "send" | "stop" | "openDelegation" | "routeControls"> & {
  delegation?: DelegationView
  targetPending?: boolean
  targetError?: string
  retryTarget?: () => void
  read?: import("@/shared/imports").ReadSourceChat
}

export function SideChatPane({ session, read, delegation, targetPending, targetError, retryTarget, routeControls, ...workspace }: Props) {
  const source = useSourceChat(session, read, true)
  const roots = useContext(ProjectRoots)
  const parentFiles = useContext(MessageFiles)
  const parentAccess = useWorkspaceAccess()
  const [fileError, setFileError] = useState("")
  const access = delegation && workspace.runner?.workspaceFor?.(session.id, session.participantId, session.modelId, workspace.computer)
  const files = delegation && roots ? {
    directory: delegation.directory,
    open(path: string, directory?: string) {
      setFileError("")
      const checkout = { computerId: delegation.computerId, directory: delegation.directory }
      if (!directory) return roots.open(checkout, path)
      const absolute = directory + path
      const root = roots.roots.filter(root => root.computerId === checkout.computerId && absolute.startsWith(root.directory + "/"))
        .sort((a, b) => b.directory.length - a.directory.length)[0]
      if (root) roots.open(root, absolute.slice(root.directory.length + 1))
      else setFileError("This file is outside the registered folders on the delegated computer.")
    },
  } : parentFiles
  const branch = delegation && workspace.runner?.delegations?.run(delegation)?.branch
  const delegatedName = delegation && (workspace.computer?.name ?? (delegation.computerId === "local" ? "This computer"
    : workspace.runner?.computerName?.(delegation.computerId) ?? delegation.computerId))
  const dock = delegation ? <>
    <span className="composer-route-location" title={delegation.directory}>
      <Icon icon={ComputerIcon} size={14} className="shrink-0" /><span>{delegatedName}</span>
    </span>
    {branch && <span className="composer-route-location" title={branch}><WorkspaceBranch branch={branch} /></span>}
  </> : routeControls
  return <section className="chat-pane" aria-label={`${delegation ? "Delegated" : "Side"} chat: ${session.title}`}>
    {targetError && <div className="p-3 text-sm text-destructive"><p role="alert">{targetError}</p>
      {retryTarget && <Button size="xs" variant="outline" onClick={retryTarget}>Retry</Button>}
    </div>}
    {fileError && <p role="alert" className="px-3 pt-2 text-xs text-destructive">{fileError}</p>}
    <WorkspaceAccessContext.Provider value={access || parentAccess}><MessageFiles.Provider value={files}>
      <AssistantWorkspace {...workspace} routeControls={dock} isSideChat updatingFiles={workspace.updatingFiles || Boolean(targetPending)} session={source.session!} loading={source.loading || Boolean(targetPending)}
        sourceAccountId={source.accountId} sourceImage={source.readImage} sourceError={source.error} sourceLoading={source.loading} retrySource={source.retry} />
    </MessageFiles.Provider></WorkspaceAccessContext.Provider>
  </section>
}
