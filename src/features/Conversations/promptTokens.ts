export function promptTokens(value: string) {
  return [...value.matchAll(/(?<!\S)(?:@(file|folder):("(?:\\.|[^"\\\n])*"|[^\s@"']+)|@(device):([\w-]+)(?=\s|$)|\$([\w.:-]+)(?=\s|$))/g)].flatMap(match => {
    const [, fileKind, path, deviceKind, device, skill] = match
    try {
      return [{ start: match.index, token: match[0], kind: fileKind ?? deviceKind ?? "skill",
        name: path?.startsWith('"') ? JSON.parse(path) as string : path ?? device ?? skill }]
    } catch { return [] }
  })
}

export type PromptToken = ReturnType<typeof promptTokens>[number]
