import type { CursorUsageAction, UsageAccount, UsageSnapshot, UsageSource } from "@/shared/usage"
import type { AccountView } from "@/shared/runtime"

function hasUsageReading(account: UsageAccount) {
  return account.status === "ready" || (account.status === "usage-auth" && account.limits.length > 0)
}

export class HubUsage implements UsageSource {
  private snapshot: UsageSnapshot = { refreshing: false }
  private listeners = new Set<() => void>()
  private queued = new Set<string>()
  private prefetched = false
  private fullPending = false
  private profiles = new Map<string, string>()
  private profilesReady = false
  private pendingCatalog?: AccountView[]
  private attempted = new Map<string, number>()

  constructor(private read: (path: string, timeout: number) => Promise<UsageAccount[]>, readonly cursorLogin: CursorUsageAction,
    readonly history: UsageSource["history"]) {}

  historyChanged() {
    this.publish({ historyVersion: (this.snapshot.historyVersion ?? 0) + 1 })
  }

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

  reconcile(accounts: AccountView[]) {
    if (this.snapshot.refreshing) {
      this.pendingCatalog = accounts
      return
    }
    const eligible = accounts.filter(account => account.identity && !account.authRequired && !account.error)
    const profiles = new Map(eligible.map(account => [account.id, JSON.stringify([
      account.providerKind, account.identity, account.plan, account.usageAccountKey, account.home,
    ])]))
    const cached = new Map(this.snapshot.accounts?.map(account => [account.id, account]))
    const visible = eligible.map(account => {
      const previous = cached.get(account.id)
      const unchanged = this.profiles.get(account.id) === profiles.get(account.id)
      if (previous && (unchanged || !this.profiles.has(account.id) && !this.profiles.size)) {
        return { ...previous, name: account.name, computer: account.hostName ?? "This computer" }
      }
      const provider = account.providerKind ?? "codex"
      this.queued.add(account.id)
      return { id: account.id, name: account.name, provider, computer: account.hostName ?? "This computer",
        accountKey: account.usageAccountKey, status: "checking" as const, limits: [] }
    })
    for (const id of this.queued) if (!profiles.has(id)) this.queued.delete(id)
    this.profiles = profiles
    this.profilesReady = true
    this.publish({ accounts: visible })
    this.flush()
  }

  refresh = () => {
    if (this.snapshot.refreshing) return
    this.fullPending = true
    this.flush()
  }

  refreshAccount = (id: string) => { this.refreshAccounts(new Set([id])) }

  refreshStale = () => {
    if (this.snapshot.refreshing) return
    if (!this.snapshot.accounts) { this.refresh(); return }
    const now = Date.now()
    this.refreshAccounts(new Set(this.snapshot.accounts.filter(account =>
      now - (account.checkedAt ?? this.attempted.get(account.id) ?? 0) >= 60_000 ||
      account.limits.some(limit => limit.resetsAt && limit.resetsAt <= now && limit.resetsAt > account.checkedAt!)
    ).map(account => account.id)))
  }

  refreshAccounts(accounts: ReadonlySet<string>) {
    for (const id of accounts) if (!this.profilesReady || this.profiles.has(id)) this.queued.add(id)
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
        const initial = (await this.read("/usage/limits?accounts=1", 75_000))
          .filter(account => !this.profilesReady || this.profiles.has(account.id))
        checked = true
        const checkedAt = Date.now()
        const visible = initial.map(account => {
          if (hasUsageReading(account)) return { ...account, checkedAt }
          const cached = accounts.get(account.id)
          if (account.status !== "checking" || (cached?.status !== "ready" && cached?.status !== "read-error" && cached?.status !== "usage-auth") || (account.accountKey && cached.accountKey !== account.accountKey)) return account
          return { ...cached, name: account.name, computer: account.computer }
        })
        accounts.clear()
        for (const account of visible) accounts.set(account.id, account)
        this.publish({ accounts: visible })
        accountIds = initial.filter(account => account.status === "checking").map(account => account.id)
      }
      await Promise.all(accountIds.map(async id => {
        this.attempted.set(id, Date.now())
        try {
          const timeout = accounts.get(id)?.provider === "cursor" ? 55_000 : 25_000
          const result = await this.read(`/usage/limits?${new URLSearchParams({ accountId: id })}`, timeout)
          checked = true
          const account = result.find(item => item.id === id)
          const cached = accounts.get(id)
          if (account?.status === "read-error" && cached?.checkedAt && cached.accountKey === account.accountKey) {
            accounts.set(id, { ...cached, status: "read-error" })
          } else if (account) accounts.set(id, { ...account, checkedAt: hasUsageReading(account) ? Date.now() : undefined })
          else accounts.delete(id)
        } catch {
          const account = accounts.get(id)
          if (account?.provider === "cursor") accounts.set(id, { ...account, status: "read-error" })
          else if (account?.status === "checking") accounts.set(id, { ...account, status: "unavailable" })
        }
        this.publish({ accounts: [...accounts.values()] })
      }))
      if (checked) this.publish({ checkedAt: Date.now() })
    } catch (error) {
      this.publish({ error: error instanceof Error ? error.message : "Reconnect to the Helios hub and try again." })
    } finally {
      this.publish({ refreshing: false })
      if (this.pendingCatalog) {
        const catalog = this.pendingCatalog
        this.pendingCatalog = undefined
        this.reconcile(catalog)
      }
      this.flush()
    }
  }
}
