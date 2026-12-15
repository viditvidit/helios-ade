// Per-participant stdio MCP relay exposing the project's enabled shared MCP tools natively.
// Uses the same scoped context token and /context/team endpoint so local and device runs work identically.
import { randomUUID } from "node:crypto"
import { createInterface } from "node:readline"

const token = process.env.HELIOS_CONTEXT_TOKEN
const endpoint = process.env.HELIOS_CONTEXT_URL
if (!token || !endpoint || !/^http:\/\/127\.0\.0\.1:\d+\/context\/read$/.test(endpoint)) throw new Error("Missing context connection")
const teamUrl = endpoint.replace("/context/read", "/context/team")

async function postTeam(tool: string, args: Record<string, unknown>) {
  return fetch(teamUrl, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ tool, args }),
    signal: AbortSignal.timeout(30_000),
  })
}

createInterface({ input: process.stdin }).on("line", line => {
  void (async () => {
    let request: { id?: string | number; method?: string; params?: { protocolVersion?: string; name?: string; arguments?: unknown } }
    try { request = JSON.parse(line) } catch { return }
    if (!request || request.id === undefined) return
    const send = (body: object) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: request.id, ...body })}\n`)
    try {
      if (request.method === "initialize") {
        send({ result: { protocolVersion: request.params?.protocolVersion ?? "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "helios-mcp", version: "1" } } })
        return
      }
      if (request.method === "ping") { send({ result: {} }); return }
      if (request.method === "tools/list") {
        const response = await postTeam("helios_mcp_list", {})
        const result = await response.json()
        send(response.ok ? { result: { tools: Array.isArray(result?.tools) ? result.tools : [] } } : { result: { tools: [] } })
        return
      }
      if (request.method !== "tools/call" || typeof request.params?.name !== "string") {
        send({ error: { code: -32601, message: "Tool unavailable in this project" } })
        return
      }
      const operationId = `mcp-${randomUUID()}`
      const name = request.params.name
      const args = request.params.arguments && typeof request.params.arguments === "object" && !Array.isArray(request.params.arguments)
        ? request.params.arguments : {}
      const deadline = Date.now() + 180_000
      while (true) {
        const started = Date.now()
        const response = await postTeam("helios_mcp_call", { id: operationId, name, arguments: args })
        const result = await response.json()
        const waiting = response.ok && ["approval", "running"].includes(result?.state)
        // An approval waits for the user's decision (the hub cancels it if the turn ends), so giving up here
        // could let a write run after the agent moved on. Only a running call stops polling at the deadline.
        if (!waiting || (result?.state === "running" && Date.now() >= deadline)) {
          if (response.ok && result?.state === "completed" && Array.isArray(result.content)) {
            // Forward the server's own blocks (images, resources) and its error flag unchanged.
            send({ result: { content: result.content, isError: result.isError === true } })
            break
          }
          if (result?.state === "running") {
            send({ result: { content: [{ type: "text", text: `Operation ${operationId} is still running on the Helios hub and its outcome is not known yet. Do not repeat it; its result will appear in Work details.` }], isError: true } })
            break
          }
          const failed = !response.ok || ["cancelled", "failed", "uncertain"].includes(result?.state)
          const text = result?.state === "completed" && typeof result.data === "string" ? result.data : JSON.stringify(result)
          send({ result: { content: [{ type: "text", text }], isError: failed } })
          break
        }
        await new Promise(resolve => setTimeout(resolve, Math.max(0, 1200 - (Date.now() - started))))
      }
    } catch {
      send({ result: { content: [{ type: "text", text: "The MCP operation status is unavailable. Do not retry a write without checking the server." }], isError: true } })
    }
  })()
})
