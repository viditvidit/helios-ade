# Context and linked history

[Internals guide](README.md) · [Run lifecycle](run-lifecycle.md)

One conversation can show work from several provider sessions. Each participant owns a binding to a native session. Helios keeps the account and native ID together, so returning to a participant resumes only that account's session. The shared transcript is the source for handoffs.

## Handoffs

The hub records settled turns as attributed context items with ordered positions. Each participant stores the highest position it has acknowledged. For a new turn, the hub reads items after that position. A participant with an existing native session receives new peer work and can rely on its provider for its own earlier messages.

```mermaid
flowchart LR
    T["Recorded work in the shared chat"]
    C["Participant's acknowledged position"]
    G["Current checkout's Git status and diff summaries"]
    P["Bounded packet of attributed excerpts"]
    U["Current user message"]
    A["Selected provider session"]
    T --> P
    C --> P
    G --> P
    P -->|"Quoted evidence"| A
    U -->|"Current request"| A
    A -. Read specific originals .-> T
```

A new participant’s handoff includes the original objective when available, the current checkout’s Git head and change summaries, and recent relevant turns. Codex continuations reuse the most recently used compatible native thread for the chat, account, and computer. They receive unseen shared messages and a workspace snapshot when the working directory, Git summary, or registered folder information has changed. The builder targets a 24,000-character budget and marks omitted or shortened items with identities the agent can use to retrieve the originals. If Git metadata is unavailable, the packet says so. Managed turns in projects with multiple folders also receive the folder locations, their computer availability, and the active checkout.

For example, on the first Codex turn after a Cursor diagnosis, Codex receives recent Cursor work as quoted evidence. When you switch back to Cursor after Codex changes the code, Cursor resumes its own conversation and receives new peer work since its last acknowledged position. If Codex wrote on a different computer, the receiving agent gets context about that work and a snapshot of its own checkout. The changed files still need to reach that checkout separately.

The position advances after the runtime acknowledges context delivery. Native commands that bypass the packet leave that context pending. Side chats and Compare attempts include excerpts from their parent on the first turn. Delegated tasks receive only a link to it. All can read the original parent transcript. [Context builder](../../hub/context.ts) · [Participant cursor](../../hub/participants.ts)

## Reading original evidence

The hub starts a scoped helper for providers that can use the context bridge. During an active run, `helios_context_read` can page through shared items by position or read a specific item by ID and offset. A parent side-chat relationship or a linked source in the same project lets the agent request that transcript. A link identifies the source even when several account homes contain the same native ID.

The coordinating hub checks explicit chat references against the current run before serving a cross-project read. It records the IDs from the submitted prompt and accepted steering and carries them to continuations. Referenced reads use the same paginated transcript as parent reads, including saved turns, recorded tool output, and available linked history. References inside returned history or agent-created delegation prompts do not authorize further reads.

The bridge resolves project reads and commands by computer and registered folder. Codex uses its native tools across registered project folders on the execution computer and uses these bridge tools for another computer. Commands use the permissions of the requesting turn and run inside a sandbox on the target. A parent agent can delegate bounded work in its project and read the task status. Device-owned runs relay these calls through the coordinating hub. Access expires with the originating run, and pending device requests can expire during a disconnect. [Context bridge](../../hub/contextMcp.ts) · [Device relay](../../hub/deviceRuns.ts) · [Direct project access](../../hub/README.md#direct-project-access)

## Source discovery

**Add all project chats** asks connected accounts for history that matches projects already added. Codex uses its native history index. Cursor and Antigravity must advertise both listing and transcript loading over ACP. The hub collects discovery results before checking the workspace revision and writing links in one transaction.

| Source case | How Helios handles it |
| --- | --- |
| Local source belongs to an added project | Match the canonical working directory and add a link to that project. |
| Local source refers to a folder outside the added projects | Skip the source. Open that folder as a project and run the import to link its chats. |
| Source is on a connected device | Match the source directory against that device's explicit project mapping. |
| History is already linked or bound to a managed participant | Deduplicate by source provenance or the account and native-session binding. |
| Provider or device is temporarily unavailable | Keep existing links and report discovery warnings. A previously read ACP source can use its last cached transcript. |

For example, suppose `native-42` appears in two independent account homes. The account or source provenance distinguishes the two sessions. Repeated refreshes of one account keep a single link for its original source. The shared thread uses a Helios ID. The import stores the source provider, host, account home, and native ID. [Discovery and replay](../../hub/providerHistory.ts) · [Import records](../../hub/store.ts)

## Continue an old conversation

The first managed reply to a linked Codex chat verifies the account home, native thread, and checkout before binding the original session. Helios can then show the original transcript followed by managed turns in the same chat. A device verifies its own session and mapping when it owns execution.

ACP replay instead loads a readable transcript. The first send in an imported chat binds the native session to a new participant (`ProviderHistory.resume`) and saves the transcript as the chat's archive, so later reads no longer replay the session. Prompts the harness injected itself (`<ci-monitor-event>`, hooks, system reminders) are dropped and their replies join the previous turn. Native tool results and attachments may be missing from the replay. [User steps for opening history](../user/agents-and-chats.md#open-linked-history)

Next, [trace workspace selection and delegated chats](workspaces-and-team.md).
