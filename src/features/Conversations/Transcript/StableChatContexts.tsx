import { useLayoutEffect, useMemo, useRef, type ReactNode } from "react"
import { ChatPreviewLinks } from "@/shared/previewLinks"
import { ChatGitHubLinks } from "@/shared/githubLinks"
import { AddToChat, AskInSideChat } from "../Selection/SelectionToChat"
import { GenerativeUiSend } from "../GenerativeUi/send"
import { SourceImageContext } from "../Attachments/ChatImage"
import { ToolOutputSource } from "./ToolOutput"
import { MentionComputerName, MessageFiles } from "./MessageText"
import type { ComponentProps } from "react"

// The workspace rebuilds these callbacks on every render (each draft keystroke). Consumers re-render when a context value changes,
// so hand them stable wrappers that call the latest callback, and keep each context's presence unchanged.
export function useStableFn<Args extends unknown[], Result>(fn: ((...args: Args) => Result) | undefined) {
  const latest = useRef(fn)
  useLayoutEffect(() => { latest.current = fn })
  const present = Boolean(fn)
  return useMemo(() => present ? (...args: Args) => latest.current!(...args) : undefined, [present])
}

type Ask = ComponentProps<typeof AskInSideChat.Provider>["value"]
type Props = {
  addToChat?: ComponentProps<typeof AddToChat.Provider>["value"]
  ask?: Ask
  messageFiles?: ComponentProps<typeof MessageFiles.Provider>["value"]
  sourceImage?: ComponentProps<typeof SourceImageContext.Provider>["value"]
  toolOutput?: ComponentProps<typeof ToolOutputSource.Provider>["value"]
  openGitHub?: ComponentProps<typeof ChatGitHubLinks.Provider>["value"]
  openPreview?: ComponentProps<typeof ChatPreviewLinks.Provider>["value"]
  computerName?: ComponentProps<typeof MentionComputerName.Provider>["value"]
  sendFromUi?: ComponentProps<typeof GenerativeUiSend.Provider>["value"]
  children: ReactNode
}

export function StableChatContexts({ addToChat, ask, messageFiles, sourceImage, toolOutput, openGitHub, openPreview, computerName, sendFromUi, children }: Props) {
  const stableAdd = useStableFn(addToChat)
  const stableAsk = useStableFn(ask?.ask)
  const stableSourceImage = useStableFn(sourceImage)
  const stableToolOutput = useStableFn(toolOutput)
  const stableGitHub = useStableFn(openGitHub)
  const stablePreview = useStableFn(openPreview)
  const stableName = useStableFn(computerName)
  const stableSend = useStableFn(sendFromUi)
  const models = ask?.models
  const defaultModelId = ask?.defaultModelId
  const askValue = useMemo(() => models && stableAsk ? { models, defaultModelId, ask: stableAsk } : undefined, [models, defaultModelId, stableAsk])
  return <AddToChat.Provider value={stableAdd}><AskInSideChat.Provider value={askValue}><MessageFiles.Provider value={messageFiles}>
    <SourceImageContext.Provider value={stableSourceImage}><ChatGitHubLinks.Provider value={stableGitHub}><ChatPreviewLinks.Provider value={stablePreview}>
      <MentionComputerName.Provider value={stableName}><GenerativeUiSend.Provider value={stableSend}><ToolOutputSource.Provider value={stableToolOutput}>{children}</ToolOutputSource.Provider></GenerativeUiSend.Provider></MentionComputerName.Provider>
    </ChatPreviewLinks.Provider></ChatGitHubLinks.Provider></SourceImageContext.Provider>
  </MessageFiles.Provider></AskInSideChat.Provider></AddToChat.Provider>
}
