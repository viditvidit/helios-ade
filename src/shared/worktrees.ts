export type RetainedTree = {
  threadId: string; directory: string; checkout: string; computerId: string; branch: string
  title?: string; updatedAt?: number; kib?: number; ignored: string[]
  blocker?: string; removed?: boolean; recommendation?: string
}
