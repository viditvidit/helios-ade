import { useEffect, useRef, useState } from "react"
import type { GitHubContext, GitHubFilter, GitHubKind, GitHubPage, GitHubRow, GitHubScope, GitHubTarget } from "@/shared/github"
import { GitHubFeedback, readGitHub, type GitHubGateway } from "./githubClient"

export type GitHubCheckoutChoice = GitHubTarget & { label: string; project: string }
export type GitHubInboxRoute = { target: GitHubTarget; scope: GitHubScope; context: GitHubContext; project: string }
export type GitHubInboxRow = GitHubRow & { route: GitHubInboxRoute }
type InboxFailure = { source: string; message: string }

function failedSource(source: string, result: PromiseSettledResult<unknown>): InboxFailure[] {
  if (result.status === "fulfilled" || result.reason instanceof GitHubFeedback && result.reason.issue.code === "no-remote") return []
  return [{ source, message: result.reason instanceof Error ? result.reason.message : "Could not load this GitHub source." }]
}

export function sameCheckout(a: GitHubTarget, b: GitHubTarget) {
  return a.projectId === b.projectId && a.hostId === b.hostId && a.directory === b.directory
}

async function readSources<T, R>(sources: T[], read: (source: T) => Promise<R>) {
  const results: PromiseSettledResult<R>[] = []
  let next = 0
  await Promise.all(Array.from({ length: Math.min(4, sources.length) }, async () => {
    while (next < sources.length) {
      const index = next++
      try { results[index] = { status: "fulfilled", value: await read(sources[index]) } }
      catch (reason) { results[index] = { status: "rejected", reason } }
    }
  }))
  return results
}

export function useGitHubInbox(gateway: GitHubGateway, choices: GitHubCheckoutChoice[], kind: GitHubKind, filter: GitHubFilter, page: number, refresh: number) {
  const key = JSON.stringify({ choices, kind, filter, page })
  const previousRefresh = useRef(refresh)
  const [result, setResult] = useState<{ key: string; refresh: number; routes: GitHubInboxRoute[]; rows: GitHubInboxRow[]; more: boolean; loaded: number; failures: InboxFailure[] }>()
  useEffect(() => {
    let active = true
    const force = previousRefresh.current !== refresh
    previousRefresh.current = refresh
    const query = JSON.parse(key) as { choices: GitHubCheckoutChoice[]; kind: GitHubKind; filter: GitHubFilter; page: number }
    async function load() {
      const discovered = await readSources(query.choices, async ({ label: _label, project, ...target }) => {
        const context = await readGitHub<GitHubContext>(gateway, { target, action: { kind: "context" } }, force)
        return context.remotes.map(remote => ({
          target, context, project, scope: { repo: remote.repo, remote: remote.name, accountId: context.account.id },
        }))
      })
      if (!active) return
      const routes = discovered.flatMap(source => source.status === "fulfilled" ? source.value : [])
      const repositories = new Map<string, GitHubInboxRoute[]>()
      for (const route of routes) {
        const group = repositories.get(route.scope.repo) ?? []
        group.push(route)
        repositories.set(route.scope.repo, group)
      }
      const sources = [...repositories.entries()]
      const pages = await readSources(sources, async ([, candidates]) => {
        for (const [index, route] of candidates.entries()) {
          try {
            const result = await readGitHub<GitHubPage<GitHubRow>>(gateway, {
              target: route.target, scope: route.scope, action: { kind: "search", item: query.kind, filter: query.filter, page: query.page },
            }, force)
            return { rows: result.rows.map(row => ({ ...row, route })), more: result.more }
          } catch (error) {
            if (index === candidates.length - 1) throw error
          }
        }
        return { rows: [], more: false }
      })
      if (!active) return
      const available = pages.flatMap(source => source.status === "fulfilled" ? [source.value] : [])
      const failures = [
        ...discovered.flatMap((result, index) => {
          const choice = query.choices[index]
          return failedSource(`${choice.project} · ${choice.label}`, result)
        }),
        ...pages.flatMap((result, index) => failedSource(sources[index][0], result)),
      ]
      const time = (row: GitHubInboxRow) => query.filter.sort === "created" ? row.createdAt ?? row.updatedAt : row.updatedAt
      const rows = available.flatMap(source => source.rows).sort((a, b) => time(b).localeCompare(time(a)))
      setResult({ key, refresh, routes, rows, more: available.some(source => source.more), loaded: available.length, failures })
    }
    void load()
    return () => { active = false }
  }, [gateway, key, refresh])
  const current = result?.key === key ? result : undefined
  return { routes: result?.routes ?? [], rows: current?.rows ?? [], more: current?.more ?? false, loaded: current?.loaded ?? 0,
    loading: !current, refreshing: result?.refresh !== refresh, failures: current?.failures ?? [] }
}
