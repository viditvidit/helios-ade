export function visibleConversationTurns<T extends { id: string; replacesTurnId?: string }>(turns: readonly T[]): T[] {
  const visible: T[] = []
  for (const turn of turns) {
    if (turn.replacesTurnId) {
      const index = visible.findIndex(previous => previous.id === turn.replacesTurnId)
      if (index >= 0) visible.length = index
    }
    visible.push(turn)
  }
  return visible
}
