// A per-participant MCP bridge. Each hub handler checks the requesting run.
import { createInterface } from "node:readline"
import { delegateTool, delegationStatusTool, projectExecTool, projectReadTool } from "./coordinationTools.ts"
import { contextTool } from "./context.ts"
import { publishHtmlPath, publishHtmlTool } from "./htmlOutputs.ts"

const token = process.env.HELIOS_CONTEXT_TOKEN
const endpoint = process.env.HELIOS_CONTEXT_URL
const tools = [contextTool, delegateTool, delegationStatusTool, projectReadTool, projectExecTool, publishHtmlTool]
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
      if (request.method === "tools/list") { send({ result: { tools } }); return }
      const { name, arguments: args } = request.params ?? {}
      if (request.method !== "tools/call" || !tools.some(tool => tool.name === name)) { send({ error: { code: -32601, message: "Tool unavailable in this chat" } }); return }
      const reader = name === contextTool.name
      const publisher = name === publishHtmlTool.name
      const delegated = name === delegateTool.name
      const call = () => fetch(reader ? endpoint : endpoint.replace("/context/read", publisher ? publishHtmlPath : "/context/team"), { method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(reader || publisher ? args ?? {} : { tool: name, args: args ?? {} }), signal: AbortSignal.timeout(30_000) })
      const deadline = Date.now() + (delegated ? 195_000 : 180_000)
      while (true) {
        const response = await call()
        const result = publisher && response.status === 413 ? { error: "Provide HTML of at most 512 KiB." } : await response.json()
        const waiting = delegated ? result?.waitForResult === true :
          name === projectExecTool.name && ["approval", "running"].includes(result?.state)
        if (!waiting || !response.ok || Date.now() >= deadline) {
          const commandFailed = name === projectExecTool.name && (result?.state === "cancelled" ||
            (result?.state === "completed" && result.exitCode !== 0))
          send({ result: { content: [{ type: "text", text: JSON.stringify(result) }], isError: !response.ok || commandFailed || ["failed", "uncertain"].includes(result?.state) } })
          break
        }
        await new Promise(resolve => setTimeout(resolve, delegated ? 2000 : 1200))
      }
    } catch { send({ result: { content: [{ type: "text", text: request.params?.name === projectExecTool.name ?
      "The command status is unavailable. Use the same operation ID and inputs to check the receipt. Do not launch a replacement command." :
      request.params?.name === publishHtmlTool.name ? "HTML publishing is unavailable. Retry the same output or reply in text." :
      "Context unavailable. Retry the read; do not assume missing evidence." }], isError: true } }) }
  })()
})
