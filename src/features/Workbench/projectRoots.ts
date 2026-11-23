import { createContext } from "react"
import type { FileRoot } from "@/features/Sessions/workspaceState"
import type { WorkspaceAccess } from "@/shared/hosts"

export const sameFileRoot = (left?: FileRoot, right?: FileRoot) =>
  Boolean(left && right && left.computerId === right.computerId && left.directory === right.directory)

export const fileRootKey = (root: FileRoot) => JSON.stringify([root.computerId, root.directory])

export const ProjectRoots = createContext<{
  roots: FileRoot[]
  accessFor: (root: FileRoot) => WorkspaceAccess | undefined
  nameFor: (root: FileRoot) => string
  offline: (root: FileRoot) => boolean
  open: (root: FileRoot, path: string) => void
  reveal: (root: FileRoot, path: string) => void
} | undefined>(undefined)
