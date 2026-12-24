import { codeFences } from "./codeFences.ts"

/**
 * Tells whether a position in a prompt is inside a code fence, a quote, element or GitHub pill, or a quoted path.
 * That text is quoted content, so mentions and commands in it are never acted on or granted access.
 */
export function promptLiterals(prompt: string) {
  // Pills and paths are found separately, so an unfinished `@file:"` cannot expose the text of a pill after it.
  const quoted = [/@(?:quote|element|github):"(?:\\.|[^"\\\n])*"/g, /@(?:file|folder):"(?:\\.|[^"\\\n])*"/g]
    .flatMap(pattern => [...prompt.matchAll(pattern)].map(match => ({ start: match.index, end: match.index + match[0].length })))
  const ranges = [...codeFences(prompt), ...quoted]
  return (offset: number) => ranges.some(({ start, end }) => offset > start && offset < end)
}
