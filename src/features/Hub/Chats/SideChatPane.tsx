import { DeviceIcon } from "@/components/DeviceIcon"
import { AssistantWorkspace } from "@/features/Conversations"
import { useContext, useState, type ComponentProps } from "react"
import { MessageFiles } from "@/features/Conversations"
import { ProjectRoots, fileRootKey, sameFileRoot, type WorkingTree } from "@/features/Workbench"
import type { FileRoot } from "@/features/Sessions"
import type { ProjectFolder } from "@/shared/hub"
import { checkoutAccess, WorkspaceAccessContext } from "../Workspace/workspaceAccess"
import type { DelegationView } from "@/shared/delegation"
import type { WorkspaceAccess } from "@/shared/hosts"
import { WorkspaceBranch } from "@/components/WorkspaceBranch"
import type { useSourceChat } from "./useSourceChat"
import { Button } from "@/components/ui/button"

type Props = Pick<ComponentProps<typeof AssistantWorkspace>, "session" | "directory" | "computer" | "runner" | "running" | "updatingFiles" | "runtimeRequests" | "changeCount" | "reviewChanges" | "edit" | "editFrom" | "send" | "stop" | "openDelegation" | "routeControls"> & {
  split?: boolean
  projectRoots?: { projectId: string; directory: string; folders: readonly ProjectFolder[] }
  delegation?: DelegationView
  access?: WorkspaceAccess
  workingTrees: WorkingTree[]
  targetPending?: boolean
  targetError?: string
  retryTarget?: () => void
  source: ReturnType<typeof useSourceChat>
}

const unavailable = async () => { throw new Error("The side chat’s computer is unavailable.") }
const unavailableAccess: WorkspaceAccess = { id: "side-chat-unavailable", remote: () => true,
  invoke: unavailable, preview: unavailable, label: () => "Computer unavailable" }

export function SideChatPane({ session, source, split, projectRoots, delegation, access, workingTrees, targetPending, targetError, retryTarget, routeControls, ...workspace }: Props) {
  const roots = useContext(ProjectRoots)
  const [fileError, setFileError] = useState("")
  const computer = workspace.computer
  const checkout = delegation ? { computerId: delegation.computerId, directory: delegation.directory }
    : computer?.directory ? { computerId: computer.id, directory: computer.directory } : undefined
  const ownRoots = projectRoots ? (() => {
    const registered = [
      ...projectRoots.folders.map(folder => ({ computerId: folder.hostId, directory: folder.directory })),
      ...(computer ? (computer.folders ?? []).map(directory => ({ computerId: computer.id, directory })) : []),
    ]
    const map = new Map(registered.map(root => [fileRootKey(root), root]))
    return {
      map,
      list: checkout && !map.has(fileRootKey(checkout)) ? [checkout, ...map.values()] : [...map.values()],
    }
  })() : undefined
  const project = roots && {
    ...roots,
    roots: ownRoots ? ownRoots.list : checkout && !roots.roots.some(root => sameFileRoot(root, checkout)) ? [checkout, ...roots.roots] : roots.roots,
    workingTrees: ownRoots ? workingTrees : [...workingTrees, ...roots.workingTrees ?? []],
    offline: (root: FileRoot) => computer?.id === root.computerId ? !computer.available : ownRoots ? false : roots.offline(root),
    accessFor: (root: FileRoot) => sameFileRoot(root, checkout) ? access
      : ownRoots ? (ownRoots.map.has(fileRootKey(root)) ? checkoutAccess(workspace.runner, root, projectRoots!.directory, projectRoots!.projectId) : undefined)
      : roots.accessFor(root),
  }
  const files = checkout && project ? {
    directory: checkout.directory,
    open(path: string, directory?: string) {
      setFileError("")
      if (!directory) return project.open(checkout, path)
      const absolute = directory.replace(/\/$/, "") + "/" + path
      const root = project.roots.filter(root => root.computerId === checkout.computerId && absolute.startsWith(root.directory + "/"))
        .sort((a, b) => b.directory.length - a.directory.length)[0]
      if (root) project.open(root, absolute.slice(root.directory.length + 1))
      else setFileError("This file is outside the registered folders on the side chat’s computer.")
    },
  } : undefined
  const branch = delegation && workspace.runner?.delegations?.run(delegation)?.branch
  const delegatedName = delegation && (workspace.computer?.name ?? (delegation.computerId === "local" ? "This computer"
    : workspace.runner?.computerName?.(delegation.computerId) ?? delegation.computerId))
  const dock = delegation ? <>
    <span className="inline-flex h-[26px] min-w-0 flex-[0_1_auto] items-center gap-1.5 px-2 text-[12px] text-muted-foreground" title={`This delegated task uses its recorded checkout in ${delegation.directory}`}>
      <DeviceIcon computerId={delegation.computerId} size={14} className="shrink-0" /><span className="min-w-0 truncate">{delegatedName}</span>
    </span>
    {branch && <span className="inline-flex h-[26px] min-w-0 flex-[0_1_auto] items-center gap-1.5 px-2 text-[12px] text-muted-foreground" title={`Branch recorded for this delegated task · ${branch}`}><WorkspaceBranch variant="detail" branch={branch} /></span>}
  </> : routeControls
  return <section className="@container flex h-full min-h-0 min-w-0 shrink-0 flex-col" aria-label={`${split ? "Split" : delegation ? "Delegated" : "Side"} chat: ${session.title}`}>
    {targetError && <div className="p-3 text-sm text-destructive"><p role="alert">{targetError}</p>
      {retryTarget && <Button size="xs" variant="outline" onClick={retryTarget}>Retry</Button>}
    </div>}
    {fileError && <p role="alert" className="px-3 pt-2 text-xs text-destructive">{fileError}</p>}
    <WorkspaceAccessContext.Provider value={access ?? unavailableAccess}><ProjectRoots.Provider value={project}><MessageFiles.Provider value={files}>
      <AssistantWorkspace {...workspace} routeControls={dock} splitPane={split} isSideChat={!split} updatingFiles={workspace.updatingFiles || Boolean(targetPending)} session={source.session!} loading={source.loading || Boolean(targetPending)}
        sourceAccountId={source.accountId} sourceImage={source.readImage} sourceError={source.error} sourceLoading={source.loading} retrySource={source.retry} />
    </MessageFiles.Provider></ProjectRoots.Provider></WorkspaceAccessContext.Provider>
  </section>
}
