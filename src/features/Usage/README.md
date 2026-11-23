# Agent usage

**Settings → Usage** groups configured accounts by agent and shows each account’s remaining allowance and reset time. The refresh icon checks all accounts and stays disabled while a check is in progress. Connections for the same verified Codex user and ChatGPT workspace share one row using the latest available quota snapshot. Hover over or focus an account’s device count to see the computer names. The comparison hides signed-out and unavailable connections. Antigravity displays its CLI quota windows by model group. Cursor cards link to the weekly usage and account dashboards.

[UsageChart](UsageChart.tsx) uses D3 to size each remaining-allowance bar. The adjacent percentage and reset time convey the same information in text. Reset times use the desktop’s time zone.

Usage shares the standard Settings width. Each agent has its own card, and the quota bar grows within each compact row. Reset times align on the trailing edge. In narrow cards, the bar and reset time sit below the limit label and percentage.

Helios prefetches usage after initial agent discovery and keeps the results for the hub connection. Each account’s quota loads independently. After a completed response, Helios checks the responding account in the background. Switching Settings tabs reads the cache. Existing values remain visible during a check.
