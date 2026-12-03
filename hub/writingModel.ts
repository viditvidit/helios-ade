import { Codex, type Frame } from "./codex.ts"
import { AcpAgent, type AcpAccount } from "./acpAgent.ts"
import { record } from "./acp.ts"

export async function writeWithCodex(binary: string, version: string, home: string, cwd: string, model: string, prompt: string) {
  let receive: (frame: Frame) => void = () => {}
  let fail: (error: Error) => void = () => {}
  const rpc = new Codex(version, binary, home, frame => {
    if (frame.method && frame.id !== undefined) rpc.reject(frame.id)
    else receive(frame)
  }, error => fail(error), { cwd, env: process.env })
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const { thread } = await rpc.request<{ thread: { id: string } }>("thread/start", {
      cwd, model, ephemeral: true, sandbox: "read-only", approvalPolicy: "never",
      config: { mcp_servers: {}, web_search: "disabled" },
    })
    const completed = new Promise<string>((resolve, reject) => {
      fail = reject
      timer = setTimeout(() => reject(new Error("The writing model timed out.")), 90_000)
      let answer = ""
      receive = frame => {
        if (frame.params?.threadId !== thread.id) return
        const item = record(frame.params.item)
        if (frame.method === "item/completed" && item.type === "agentMessage" && item.phase !== "commentary" && typeof item.text === "string") answer = item.text
        if (frame.method === "turn/completed") {
          if (record(frame.params.turn).status === "completed") resolve(answer)
          else reject(new Error("The writing model did not complete its response."))
        }
      }
    })
    const [, answer] = await Promise.all([rpc.request("turn/start", {
      threadId: thread.id,
      input: [{ type: "text", text: prompt }],
      outputSchema: {
        type: "object", properties: { title: { type: "string" }, body: { type: "string" } },
        required: ["title", "body"], additionalProperties: false,
      },
    }), completed])
    return answer
  } finally {
    clearTimeout(timer)
    await rpc.close()
  }
}

export async function writeWithAcp(account: AcpAccount, binary: string, env: NodeJS.ProcessEnv, cwd: string, model: string, prompt: string, authMethod?: string) {
  let answer = ""
  let timer: ReturnType<typeof setTimeout> | undefined
  const agent = new AcpAgent(account, binary, cwd, env, message => {
    if (message.id !== undefined) { agent.rpc.reject(message.id); return }
    const update = record(record(message.params).update)
    const content = record(update.content)
    if (update.sessionUpdate === "agent_message_chunk" && typeof content.text === "string") answer += content.text
  })
  try {
    await agent.open(cwd, [], undefined, authMethod)
    await agent.configure(model, undefined, agent.capabilities.modes.find(mode => mode.id === "plan")?.id, "ask")
    await Promise.race([
      agent.prompt([{ type: "text", text: prompt }]),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("The writing model timed out.")), 90_000) }),
    ])
    return answer
  } finally {
    clearTimeout(timer)
    await agent.close()
  }
}
