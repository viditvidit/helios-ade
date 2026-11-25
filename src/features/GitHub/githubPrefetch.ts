import { useEffect, useRef } from "react"
import type { GitHubCheck, GitHubCommit, GitHubCommitDetail, GitHubFile, GitHubPage, GitHubScope, GitHubTarget } from "@/shared/github"
import { readGitHub, type GitHubGateway } from "./githubClient"

export function useGitHubPullPrefetch(gateway: GitHubGateway, target: GitHubTarget, scope: GitHubScope, number: number, head: string, base: string, revision: number) {
  const key = JSON.stringify({ target, scope, number, head, base })
  const previous = useRef({ key, revision })
  useEffect(() => {
    const request = JSON.parse(key) as { target: GitHubTarget; scope: GitHubScope; number: number; head: string; base: string }
    const route = { target: request.target, scope: request.scope }
    const { number, head, base } = request
    const force = previous.current.key === key && previous.current.revision !== revision
    previous.current = { key, revision }
    let active = true

    async function preloadPages(read: (page: number) => Promise<boolean>) {
      // Match the hub's page limit. Each stream stops queuing work when the reader closes.
      for (let page = 1; active && page <= 100; page++) {
        if (!await read(page)) break
      }
    }

    void readGitHub<GitHubCheck[]>(gateway, { ...route, action: { kind: "checks", number, head } }, force).catch(() => {})
    void preloadPages(async page => (await readGitHub<GitHubPage<GitHubFile>>(gateway, {
      ...route, action: { kind: "files", number, page, head, base },
    }, force)).more).catch(() => {})
    void preloadPages(async page => {
      const commits = await readGitHub<GitHubPage<GitHubCommit>>(gateway, { ...route, action: { kind: "commits", number, page, head, base } }, force)
      const first = commits.rows[0]
      if (active && page === 1 && first) {
        void preloadPages(async page => (await readGitHub<GitHubCommitDetail>(gateway, {
          ...route, action: { kind: "commit", number, sha: first.sha, page },
        }, force)).files.more).catch(() => {})
      }
      return commits.more
    }).catch(() => {})
    return () => { active = false }
  }, [gateway, key, revision])
}
