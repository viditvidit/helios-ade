// A per-participant MCP bridge. Tokens authorize context reads and bounded delegation commands only.
import { createInterface } from "node:readline"
import { appsExecuteTool, appsSearchTool, attachTool, delegateTool, delegationStatusTool, deviceActTool, deviceCloseTool, deviceListTool, deviceOpenTool, deviceScreenshotTool, discardDelegationTool, projectExecTool, projectReadTool, skillReadTool } from "./coordinationTools.ts"
import { contextTool } from "./context.ts"
import { uiGuideResult, uiGuideTool } from "./generativeUi.ts"

const token = process.env.HELIOS_CONTEXT_TOKEN
const endpoint = process.env.HELIOS_CONTEXT_URL
const tools = [contextTool, delegateTool, delegationStatusTool, discardDelegationTool, projectReadTool, projectExecTool, uiGuideTool, attachTool, appsSearchTool, appsExecuteTool, skillReadTool, deviceListTool, deviceOpenTool, deviceScreenshotTool, deviceActTool, deviceCloseTool]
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
      // The guide is static text, so it needs no hub request.
      if (name === uiGuideTool.name) {
        try { send({ result: { content: [{ type: "text", text: uiGuideResult(args) }] } }) }
        catch (error) { send({ result: { isError: true, content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }] } }) }
        return
      }
      const reader = name === contextTool.name
      const waitingForTask = name === delegationStatusTool.name && typeof (args as { waitForTaskId?: unknown } | undefined)?.waitForTaskId === "string"
      const call = () => fetch(reader ? endpoint : endpoint.replace("/context/read", "/context/team"), { method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(reader ? args ?? {} : { tool: name, args: args ?? {} }), signal: AbortSignal.timeout(name === deviceOpenTool.name ? 210_000 : name?.startsWith("helios_device_") ? 95_000 : 30_000) })
      const deadline = Date.now() + (waitingForTask ? 195_000 : 180_000)
      while (true) {
        const started = Date.now()
        const response = await call()
        const result = await response.json()
        // Commands, app actions, and attachments return a receipt; repeat the same call while it waits for approval or runs.
        const receipt = name === projectExecTool.name || name === appsExecuteTool.name || name === attachTool.name
        const waiting = waitingForTask ? result?.waitForResult === true : receipt && ["approval", "running"].includes(result?.state)
        if (!waiting || !response.ok || Date.now() >= deadline) {
          if (response.ok && name === deviceScreenshotTool.name && typeof result?.data === "string") {
            const { data, ...metadata } = result
            send({ result: { content: [{ type: "image", mimeType: "image/png", data }, { type: "text", text: JSON.stringify(metadata) }] } })
            break
          }
          const commandFailed = receipt && (result?.state === "cancelled" ||
            (name === projectExecTool.name && result?.state === "completed" && result.exitCode !== 0))
          send({ result: { content: [{ type: "text", text: JSON.stringify(result) }], isError: !response.ok || commandFailed || ["failed", "uncertain"].includes(result?.state) } })
          break
        }
        // A wait the hub held for several seconds is asked again at once; quick answers are paced.
        await new Promise(resolve => setTimeout(resolve, Math.max(0, (waitingForTask ? 2000 : 1200) - (Date.now() - started))))
      }
    } catch { send({ result: { content: [{ type: "text", text: [projectExecTool.name, appsExecuteTool.name].includes(String(request.params?.name)) ?
      "The operation status is unavailable. Use the same operation ID and inputs to check the receipt. Do not launch a replacement." :
      request.params?.name === attachTool.name ? "The attachment status is unavailable. Repeat the same call; files are not duplicated." :
      request.params?.name?.startsWith("helios_device_") ? "Simulator result unavailable. Check the device state before repeating any action." :
      "Context unavailable. Retry the read; do not assume missing evidence." }], isError: true } }) }
  })()
})
