// A per-participant MCP bridge. Tokens authorize context reads and bounded team commands only.
import { createInterface } from "node:readline"
import { assignTool, statusTool, peerTool } from "./coordination-tools.ts"
import { contextTool } from "./context.ts"

const token = process.env.HELIOS_CONTEXT_TOKEN
const endpoint = process.env.HELIOS_CONTEXT_URL
if (!token || !endpoint || !/^http:\/\/127\.0\.0\.1:\d+\/context\/read$/.test(endpoint)) throw new Error("Missing context connection")
createInterface({ input: process.stdin }).on("line", line => {
  void (async () => {
    let request: { id?: string | number; method?: string; params?: { protocolVersion?: string; name?: string; arguments?: unknown } }
    try { request = JSON.parse(line) } catch { return }
    if (!request || request.id === undefined) return
    const send = (body: object) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: request.id, ...body })}\n`)
    try {
      if (request.method === "initialize") { send({ result: { protocolVersion: request.params?.protocolVersion ?? "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "helios-context", version: "1" } } }); return }
      if (request.method === "ping") { send({ result: {} }); return }
      if (request.method === "tools/list") { send({ result: { tools: [contextTool, assignTool, statusTool, peerTool] } }); return }
      if (request.method !== "tools/call" || ![contextTool.name, assignTool.name, statusTool.name, peerTool.name].includes(request.params?.name ?? "")) { send({ error: { code: -32601, message: "Only the read-only context tool is available" } }); return }
      const response = await fetch(request.params?.name === contextTool.name ? endpoint : endpoint.replace("/context/read", "/context/team"), { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(request.params?.name === contextTool.name ? request.params.arguments ?? {} : { tool: request.params?.name, args: request.params?.arguments ?? {} }), signal: AbortSignal.timeout(30_000) })
      const result = await response.json()
      send({ result: { content: [{ type: "text", text: JSON.stringify(result) }], isError: !response.ok } })
    } catch { send({ result: { content: [{ type: "text", text: "Context unavailable. Retry the read; do not assume missing evidence." }], isError: true } }) }
  })()
})
