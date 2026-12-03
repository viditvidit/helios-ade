/** True when a loaded turn replaces one that is not loaded, which in a partial history lies before every loaded turn. */
export function replacesUnloadedTurn(turns: readonly { id: string; replacesTurnId?: string }[]) {
  const ids = new Set(turns.map(turn => turn.id))
  return turns.some(turn => turn.replacesTurnId !== undefined && !ids.has(turn.replacesTurnId))
}

/**
 * Hides turns that a later edit or retry replaced. In a partial history a replaced turn that is not
 * loaded precedes every loaded turn, so the replacement hides everything loaded before it.
 */
export function visibleConversationTurns<T extends { id: string; replacesTurnId?: string }>(turns: readonly T[], partial = false): T[] {
  const loaded = partial ? new Set(turns.map(turn => turn.id)) : undefined
  const visible: T[] = []
  for (const turn of turns) {
    if (turn.replacesTurnId) {
      const index = visible.findIndex(previous => previous.id === turn.replacesTurnId)
      if (index >= 0) visible.length = index
      else if (loaded && !loaded.has(turn.replacesTurnId)) visible.length = 0
    }
    visible.push(turn)
  }
  return visible
}
