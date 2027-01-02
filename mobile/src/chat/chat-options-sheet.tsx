import { AiChat01Icon, AtIcon, Camera01Icon, File01Icon, GitPullRequestIcon, Image01Icon, Shield01Icon } from "@hugeicons/core-free-icons"
import * as Haptics from "expo-haptics"
import { useEffect, useRef, useState } from "react"
import { StyleSheet, View } from "react-native"
import { hub } from "@/hub"
import { computerIcon } from "@/inbox/computer-tabs"
import { AgentIcon } from "@/ui/agent-icon"
import { BottomSheet } from "@/ui/bottom-sheet"
import { Icon } from "@/ui/icon"
import { SheetRow } from "@/ui/sheet-row"
import { UsageAccounts, UsageRing, useModelUsage } from "@/usage"
import type { Attachments } from "./attachments"
import { formatEffort, type ChatControlsState } from "./composer-controls"
import { ModelPicker } from "./model-picker"

export type OptionsPage = "options" | "model" | "mode" | "computer" | "usage"

const titles: Record<OptionsPage, string> = { options: "Chat options", model: "Model", mode: "Mode", computer: "Computer", usage: "Usage" }

/** One sheet for everything the composer can change. It opens on the options list or straight on a selector. */
export function ChatOptionsSheet({ page: openedOn, onClose, controls, attachments, onMention, onOpenChanges }: {
  /** Undefined while closed. */
  page?: OptionsPage
  onClose: () => void
  controls: ChatControlsState
  attachments?: Attachments
  onMention?: () => void
  onOpenChanges?: () => void
}) {
  const [opened, setOpened] = useState(openedOn)
  const [page, setPage] = useState<OptionsPage>("options")
  const afterClose = useRef<(() => void) | undefined>(undefined)
  // The page stays put while the sheet slides away.
  if (openedOn !== opened) {
    setOpened(openedOn)
    if (openedOn) setPage(openedOn)
  }

  const nested = openedOn === "options" && page !== "options"
  const back = nested ? () => setPage("options") : undefined
  const done = back ?? onClose
  const closeThen = (action: () => void) => () => {
    afterClose.current = action
    onClose()
  }
  const choose = (apply: () => void) => () => {
    if (process.env.EXPO_OS === "ios") void Haptics.selectionAsync().catch(() => {})
    apply()
    done()
  }
  const handleClosed = () => {
    const action = afterClose.current
    afterClose.current = undefined
    action?.()
  }

  const { computer, model } = controls
  const remaining = useModelUsage(model)
  const showsUsage = Boolean(openedOn) && page === "usage"
  useEffect(() => { if (showsUsage) hub.checkUsage() }, [showsUsage])
  const effort = formatEffort(controls.reasoningEffort, model?.reasoningEffortLabels)

  return (
    <BottomSheet visible={Boolean(openedOn)} title={titles[page]} onClose={onClose} onClosed={handleClosed} onBack={back} fill={page === "model"}>
      {page === "options" && (
        <>
          <SheetRow
            title="Model"
            value={model ? [model.name, effort].filter(Boolean).join(" · ") : "None available"}
            icon={model ? <AgentIcon agent={model.providerKind ?? "codex"} identity={model.agentId ?? model.provider} size={21} /> : <Icon icon={AiChat01Icon} size={21} />}
            onPress={() => setPage("model")}
          />
          {controls.modeOptions.length > 0 && (
            <SheetRow title="Mode" value={controls.modeLabel} icon={<Icon icon={Shield01Icon} size={21} />} onPress={() => setPage("mode")} />
          )}
          {computer && (
            <SheetRow title="Computer" value={computer.name} icon={<Icon icon={computerIcon(computer)} size={21} />} onPress={controls.computerLocked ? undefined : () => setPage("computer")} />
          )}
          <SheetRow title="Usage" value={remaining === undefined ? undefined : `${remaining}% left`} icon={<UsageRing remaining={remaining} size={21} />} onPress={() => setPage("usage")} />
          <View style={styles.gap} />
          {attachments && (
            <>
              <SheetRow title="Add photos" icon={<Icon icon={Image01Icon} size={21} />} onPress={closeThen(attachments.addPhotos)} />
              <SheetRow title="Take photo" icon={<Icon icon={Camera01Icon} size={21} />} onPress={closeThen(attachments.takePhoto)} />
              <SheetRow title="Add files" icon={<Icon icon={File01Icon} size={21} />} onPress={closeThen(attachments.addFiles)} />
            </>
          )}
          {onMention && <SheetRow title="Mention a file, app, or chat" icon={<Icon icon={AtIcon} size={21} />} onPress={closeThen(onMention)} />}
          {onOpenChanges && <SheetRow title="Review changes" chevron icon={<Icon icon={GitPullRequestIcon} size={21} />} onPress={closeThen(onOpenChanges)} />}
        </>
      )}
      {page === "model" && <ModelPicker controls={controls} onDone={done} />}
      {page === "mode" && controls.modeOptions.map(option => (
        <SheetRow
          key={option.value}
          title={option.label}
          subtitle={option.description}
          selected={option.value === controls.modeValue}
          onPress={choose(() => controls.selectMode(option))}
        />
      ))}
      {page === "usage" && <UsageAccounts model={model} />}
      {page === "computer" && controls.computers.map(item => (
        <SheetRow
          key={item.id}
          title={item.name}
          subtitle={item.available ? item.warning ?? "Connected" : "Offline"}
          subtitleColor={item.available && item.warning ? "attention" : "muted"}
          icon={<Icon icon={computerIcon(item)} size={21} />}
          disabled={!item.available}
          selected={item.id === computer?.id}
          onPress={choose(() => controls.selectComputer(item.id))}
        />
      ))}
    </BottomSheet>
  )
}

const styles = StyleSheet.create({
  gap: { height: 14 },
})
