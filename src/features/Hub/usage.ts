import type { UsageAccount, UsageSnapshot, UsageSource } from "@/shared/usage"

export class HubUsage implements UsageSource {
  private snapshot: UsageSnapshot = { refreshing: false }
  private listeners = new Set<() => void>()
  private queued = new Set<string>()
  private prefetched = false
  private fullPending = false

  constructor(private read: (path: string, timeout: number) => Promise<UsageAccount[]>) {}

  getSnapshot = () => this.snapshot
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  prefetch() {
    if (this.prefetched) return
    this.prefetched = true
    this.fullPending = true
    this.flush()
  }

  refresh = () => {
    if (this.snapshot.refreshing) return
    this.fullPending = true
    this.flush()
  }

  afterResponses(accounts: ReadonlySet<string>) {
    for (const id of accounts) this.queued.add(id)
    this.flush()
  }

  private flush() {
    if (this.snapshot.refreshing) return
    if (this.fullPending) {
      this.fullPending = false
      void this.load()
      return
    }
    if (!this.queued.size) return
    const accounts = [...this.queued]
    this.queued.clear()
    void this.load(accounts)
  }

  private publish(update: Partial<UsageSnapshot>) {
    this.snapshot = { ...this.snapshot, ...update }
    for (const listener of this.listeners) listener()
  }

  private async load(accountIds?: string[]) {
    this.publish({ refreshing: true, error: undefined })
    try {
      let checked = false
      const accounts = new Map(this.snapshot.accounts?.map(account => [account.id, account]))
      if (!accountIds) {
        const initial = await this.read("/usage/limits?accounts=1", 75_000)
        checked = true
        const checkedAt = Date.now()
        const visible = initial.map(account => {
          if (account.status === "ready") return { ...account, checkedAt }
          const cached = accounts.get(account.id)
          if (account.status !== "checking" || cached?.status !== "ready" || (account.accountKey && cached.accountKey !== account.accountKey)) return account
          return { ...cached, name: account.name, computer: account.computer }
        })
        accounts.clear()
        for (const account of visible) accounts.set(account.id, account)
        this.publish({ accounts: visible })
        accountIds = initial.filter(account => account.status === "checking").map(account => account.id)
      }
      await Promise.all(accountIds.map(async id => {
        try {
          const result = await this.read(`/usage/limits?${new URLSearchParams({ accountId: id })}`, 25_000)
          checked = true
          const account = result.find(item => item.id === id)
          if (account) accounts.set(id, { ...account, checkedAt: Date.now() })
          else accounts.delete(id)
        } catch {
          const account = accounts.get(id)
          if (account?.status === "checking") accounts.set(id, { ...account, status: "unavailable" })
        }
        this.publish({ accounts: [...accounts.values()] })
      }))
      if (checked) this.publish({ checkedAt: Date.now() })
    } catch (error) {
      this.publish({ error: error instanceof Error ? error.message : "Reconnect to the Helios hub and try again." })
    } finally {
      this.publish({ refreshing: false })
      this.flush()
    }
  }
}
