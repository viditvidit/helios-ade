import { devicePlatform, type DevicePlatform } from "../src/shared/devicePaths.ts"
import { accountDevice } from "../src/shared/devices.ts"
import { pipeline } from "node:stream/promises"
import type { Readable } from "node:stream"
import { SshPasswords } from "./sshPasswords.ts"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { execFile, spawn, type ChildProcess } from "node:child_process"
import { promisify } from "node:util"
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs"
import { realpath } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { createServer, connect } from "node:net"
import { createHash } from "node:crypto"
import type { Store } from "./store.ts"
import type { Host, HostCatalog, HostInput } from "../src/shared/hosts.ts"
import { remoteRuntime, quote } from "./remoteRuntime.ts"
import { activeRun } from "../src/shared/runtime.ts"
import { overlappingDirectories } from "./projectCommandRunner.ts"
import { git } from "./gitWorktree.ts"

type GitReply = { result: string | null } | { error: string; uncertain?: true }

function gitOutcome(reply: GitReply | null) {
  // Older remote receipts stored a successful Git action as null.
  if (reply && "error" in reply) throw new Error(reply.error)
  // A pull request action returns its URL.
  return reply && typeof reply.result === "string" ? reply.result : null
}

const execute = promisify(execFile)
export { quote } from "./remoteRuntime.ts"
export const sshArgs = (target: string) => ["-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=8", "-o", "ServerAliveInterval=10", "-o", "ServerAliveCountMax=2", target]
// Project operations that run remoteWorkspace.mjs. SSH hosts run it remotely; LAN devices run it through /device/project.
export const WORKSPACE_COMMANDS = ["project_file", "project_files", "project_search", "project_changes", "project_history", "project_branches", "project_branch_prs", "project_diff", "project_git_action", "chat_image"]
/** Runs the workspace helper on this machine, as a device runtime does for its LAN coordinator. */
export async function runWorkspaceScript(request: Record<string, unknown>): Promise<{ result: unknown } | { error: string }> {
  const env = { ...process.env }
  delete env.HELIOS_HUB_TOKEN
  const path = fileURLToPath(new URL("./remoteWorkspace.mjs", import.meta.url))
  try {
    const { stdout } = await execute(process.execPath, [path, Buffer.from(JSON.stringify(request)).toString("base64")], { env, timeout: 30_000, maxBuffer: 32 * 1024 * 1024 })
    return JSON.parse(stdout)
  } catch (failure) {
    // Match the SSH path: a helper failure is an error, not a confirmed Git outcome. Never echo the request, which can hold commit text.
    let message = "The device workspace helper failed"
    try { const reply = JSON.parse(String((failure as { stdout?: unknown }).stdout ?? "")); if (typeof reply?.error === "string") message = reply.error } catch { /* Keep the generic message. */ }
    throw new Error(message)
  }
}
const script = readFileSync(new URL("./remoteWorkspace.mjs", import.meta.url), "utf8")
const updateScript = readFileSync(new URL("./remoteUpdate.mjs", import.meta.url), "utf8")
export class Hosts {
  private updating = new Set<string>()
  private runningGit = new Set<string>()
  private savedPasswords: SshPasswords
  private passwords = new Map<string,string>()
  private askpassDirectory?: string
  private store: Store
  private connecting = new Map<string, Promise<number>>()
  private tunnels = new Map<string, { port: number; process: ChildProcess }>()
  connected: (hostId: string) => void = () => {}
  // Set by the composition root: the platform a computer's paths use.
  platformOf: (hostId: string) => DevicePlatform = () => devicePlatform(process.platform)
  // Set by the composition root: sends a workspace command to a LAN device's runtime.
  lanCall: (hostId: string, input: Record<string, unknown>) => Promise<{ result: unknown } | { error: string }> = async () => { throw new Error("LAN computers are unavailable") }
  constructor(store: Store) {
    this.store = store
    this.savedPasswords = new SshPasswords(store.hubId)
    store.db.exec("CREATE TABLE IF NOT EXISTS hosts(id TEXT PRIMARY KEY,data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS host_commands(id TEXT PRIMARY KEY,directory TEXT NOT NULL,digest TEXT NOT NULL,state TEXT NOT NULL,result TEXT)")
  }
  catalog() { return { hosts: this.hosts(), pending: this.pending().filter(op => !this.runningGit.has(op.id)) } }
  hosts(): Host[] { return this.store.db.prepare("SELECT data FROM hosts ORDER BY rowid").all().map(row => JSON.parse(String(row.data))) }
  private ownsWorkspaces(hostId: string) {
    return Boolean(this.store.db.prepare("SELECT 1 FROM projects p WHERE p.host_id=? OR EXISTS(SELECT 1 FROM device_workspaces w WHERE w.project_id=p.id AND w.host_id=?) OR EXISTS(SELECT 1 FROM json_each(p.folders) f WHERE json_extract(f.value, '$.hostId')=?) LIMIT 1").get(hostId, hostId, hostId))
  }
  host(id: string) { const host = this.hosts().find(h=>h.id===id); if(!host)throw new Error("SSH host unavailable"); return host }
  password(id: string, password: string) {
    const host=this.host(id)
    if(host.transport==="lan")throw new Error("LAN computers use their paired certificate instead of an SSH password")
    if(typeof password!=="string"||password.length>4096||/[\r\n\0]/.test(password))throw new Error("Invalid SSH password")
    if(password) { this.savedPasswords.save(id,password); this.passwords.set(id,password) }
    else { if(host.passwordSaved)this.savedPasswords.remove(id); this.passwords.delete(id) }
    this.persist({...host,passwordSaved:Boolean(password),status:"unchecked",error:undefined})
    return {configured:Boolean(password)}
  }
  ssh(host: Host, feature = "SSH access") {
    if(host.transport==="lan")throw new Error(`Not available for LAN devices yet: ${feature}`)
    let password=this.passwords.get(host.id)
    if(!password && host.passwordSaved) {
      password=this.savedPasswords.read(host.id)
      if(!password)throw new Error("The saved SSH password is unavailable. Replace it in Devices settings.")
      this.passwords.set(host.id,password)
    }
    const args=sshArgs(host.target)
    if(host.sshPort)args.unshift("-p",String(host.sshPort))
    if(!password)return {args,env:process.env}
    if(!this.askpassDirectory){
      this.askpassDirectory=mkdtempSync(join(tmpdir(),"helios-askpass-"))
      writeFileSync(join(this.askpassDirectory,"askpass"),`#!/bin/sh\nprintf '%s\\n' "$HELIOS_SSH_PASSWORD"\n`,{mode:0o700})
    }
    args.unshift("-o","BatchMode=no","-o","PreferredAuthentications=password","-o","PubkeyAuthentication=no","-o","NumberOfPasswordPrompts=1")
    return {args,env:{...process.env,SSH_ASKPASS:join(this.askpassDirectory,"askpass"),SSH_ASKPASS_REQUIRE:"force",DISPLAY:"helios",HELIOS_SSH_PASSWORD:password}}
  }
  save(input: HostInput) {
    if(this.updating.has(input.id))throw new Error("Wait for this device to finish updating")
    if (!/^[\w-]{1,100}$/.test(input.id) || typeof input.name!=="string" || !input.name.trim() || input.name.length>80 || !/^[a-zA-Z0-9_][a-zA-Z0-9_.@-]{0,200}$/.test(input.target) || ![input.node,input.codex].every(p=>typeof p==="string"&&(p===""||p==="node"||p==="codex"||p.startsWith("/"))&&!/[\r\n\0]/.test(p))) throw new Error("Enter an SSH alias and valid port; executable overrides must be absolute paths")
    if(input.sshPort!==undefined&&(!Number.isInteger(input.sshPort)||input.sshPort<1||input.sshPort>65535))throw new Error("Invalid SSH port")
    const old = this.hosts().find(h=>h.id===input.id)
    if(old?.transport==="lan")throw new Error("Pair this computer again to change its address")
    if(old && (old.target!==input.target || (old.sshPort??22)!==(input.sshPort??22))) throw new Error("Create a separate host to change its SSH address")
    if(!old && this.hosts().some(h=>h.target===input.target&&(h.sshPort??22)===(input.sshPort??22))) throw new Error("This SSH address is already saved. Edit its existing connection.")
    this.persist({passwordSaved:old?.passwordSaved,deviceCodex:old?.codex===input.codex ? old?.deviceCodex : undefined,id:input.id,name:input.name,target:input.target,node:input.node,codex:input.codex,sshPort:input.sshPort,status:"unchecked"}); return this.catalog()
  }
  private persist(host: Host) { this.store.db.prepare("INSERT INTO hosts VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data").run(host.id,JSON.stringify(host)) }
  /** Stores a LAN computer after its device accepted the pairing code. SSH settings do not apply to it. */
  savePaired(host: Host) { this.persist(host) }
  async call<T>(hostId: string, input: Record<string,unknown>, body?: Readable): Promise<T> {
    const host=this.host(hostId)
    const reply = await this.remoteReply<T>(host, input, body)
    if ("error" in reply) throw new Error(`${host.transport==="lan"?host.name:`SSH ${host.name}`}: ${reply.error}`)
    return reply.result
  }
  private async lanReply<T>(host: Host, input: Record<string, unknown>, body?: Readable): Promise<{ result: T } | { error: string }> {
    const unavailable = (feature: string) => new Error(this.platformOf(host.id) === "win32" ? `Not available on Windows devices yet: ${feature}` : `Not available for LAN devices yet: ${feature}`)
    if (body) { body.destroy(); throw unavailable("copying project folders") }
    const command = String(input.command)
    if (!WORKSPACE_COMMANDS.includes(command)) throw unavailable(command)
    // Helper errors come back as replies, so a confirmed Git error is recorded as finished, not uncertain.
    return await this.lanCall(host.id, input) as { result: T } | { error: string }
  }
  private async remoteReply<T>(host: Host, input: Record<string, unknown>, body?: Readable): Promise<{ result: T } | { error: string }> {
    if (host.transport === "lan") return this.lanReply<T>(host, input, body)
    try {
      const command=remoteRuntime(host.node,["--input-type=module","-e",input.command==="setupProject"?readFileSync(new URL("./remoteProjectSetup.mjs",import.meta.url),"utf8"):input.command==="update"?updateScript:script,Buffer.from(JSON.stringify(input)).toString("base64")])
      const ssh=this.ssh(host)
      const request=execute("ssh",[...ssh.args,command],{env:ssh.env,timeout:["setupProject","update"].includes(String(input.command))?180_000:30_000,maxBuffer:32*1024*1024})
      const upload = body && pipeline(body, request.child.stdin!).catch(error => {
        // A reused destination can close stdin before the archive finishes.
        if (error.code !== "EPIPE" && error.code !== "ERR_STREAM_PREMATURE_CLOSE") { request.child.kill(); throw error }
      })
      const [{ stdout }] = await Promise.all([request, upload])
      const reply = JSON.parse(stdout)
      if (typeof reply?.error === "string" || (reply && Object.hasOwn(reply, "result"))) return reply
      throw new Error("The remote helper did not return an operation result")
    } catch(error) {
      const failure=error as {stdout?:string;stderr?:string;message?:string}
      let reason="Connection or operation failed"
      try {reason="SSH connected; remote helper failed: "+(JSON.parse(failure.stdout??"").error??reason)} catch {reason=failure.stderr?.slice(-500)||(!failure.stdout?failure.message?.split("\n")[0]?.replace(/^Command failed:.*/, "Remote command failed"):reason)||reason}
      throw new Error(`SSH ${host.name}: ${reason}`)
    } finally { body?.destroy() }
  }
  pending(): NonNullable<HostCatalog["pending"]> {
    return this.store.db.prepare("SELECT id,directory,json_extract(result,'$.hostId') AS host_id FROM host_commands WHERE state='pending'").all()
      .map(row => ({ id: String(row.id), directory: String(row.directory), hostId: typeof row.host_id === "string" ? row.host_id : undefined }))
  }
  async at(location: {hostId: string; directory: string}, input: {id?:string;directory:string;command:string;[key:string]:unknown}, checkGit?: () => void) {
    if(!WORKSPACE_COMMANDS.includes(input.command))throw new Error("Unsupported workspace operation")
    const request = { ...input, directory: location.directory }
    if (input.command === "project_git_action" && (input.action as { kind?: string } | undefined)?.kind !== "prContext") {
      return this.write(location, input, () => this.remoteReply<string | null>(this.host(location.hostId), request), checkGit)
    }
    return this.call(location.hostId, request)
  }
  gitLock(directory: string, hostId: string) {
    const operations = this.pending().filter(op => (op.hostId ?? "local") === hostId && overlappingDirectories(op.directory, directory))
    if (operations.some(op => !this.runningGit.has(op.id))) return "uncertain"
    if (operations.length) return "busy"
  }
  async localGit(input: {id: string;directory: string;action: unknown}, check: (checkout: string) => void) {
    if (typeof input.directory !== "string" || !input.directory.startsWith("/")) throw new Error("Choose a local project folder")
    const directory = await realpath(input.directory)
    const checkout = await realpath((await git(directory, ["rev-parse", "--show-toplevel"])).replace(/\n$/, ""))
    const request = { id: input.id, directory, command: "project_git_action", action: input.action }
    const call = async (): Promise<GitReply> => {
      const env = { ...process.env }
      delete env.HELIOS_HUB_TOKEN
      const path = fileURLToPath(new URL("./remoteWorkspace.mjs", import.meta.url))
      const { stdout } = await execute(process.execPath, [path, Buffer.from(JSON.stringify(request)).toString("base64"), "--local-git"],
        { env, maxBuffer: 8 * 1024 * 1024 })
      return JSON.parse(stdout)
    }
    if ((input.action as { kind?: string } | undefined)?.kind === "prContext") return gitOutcome(await call())
    return this.write({ hostId: "local", directory: checkout }, request, call, () => check(checkout))
  }
  private async write(location: { hostId: string; directory: string }, input: { id?: string },
    call: () => Promise<GitReply>, check?: () => void) {
    const id = input.id
    if (typeof id !== 'string' || !/^[-\w]{1,120}$/.test(id)) throw new Error("Missing operation identity")
    const digest=createHash('sha256').update(JSON.stringify({location,input})).digest('hex')
    const old=this.store.db.prepare("SELECT * FROM host_commands WHERE id=?").get(id)
    if (old) {
      if (old.digest !== digest) throw new Error("Operation identity reused")
      if (old.state === 'pending') throw new Error(this.runningGit.has(id) ? "This Git action is still running." : "Review this Git action in Settings → Devices.")
      return gitOutcome(JSON.parse(String(old.result)))
    }
    const lock = this.gitLock(location.directory, location.hostId)
    if (lock === "busy") throw new Error("Wait for the active Git action to finish.")
    if (lock === "uncertain") throw new Error("Review the previous Git action in Settings → Devices.")
    check?.()
    this.store.db.prepare("INSERT INTO host_commands VALUES (?,?,?,'pending',?)").run(id, location.directory, digest, JSON.stringify({ hostId: location.hostId }))
    this.runningGit.add(id)
    try {
      const result = await call()
      if ("error" in result && result.uncertain) throw new Error(result.error)
      this.store.db.prepare("UPDATE host_commands SET state='complete',result=? WHERE id=?").run(JSON.stringify(result), id)
      return gitOutcome(result)
    } finally {
      this.runningGit.delete(id)
    }
  }
  reconcile(id:string) { if (this.runningGit.has(id)) throw new Error("Wait for the Git action to finish"); const old=this.store.db.prepare("SELECT directory FROM host_commands WHERE id=? AND state='pending'").get(id);if(!old)throw new Error("Operation is not awaiting reconciliation");this.store.db.prepare("UPDATE host_commands SET state='reconciled',result='null' WHERE id=?").run(id);return this.catalog() }
  async probe(id: string) {
    const host=this.host(id)
    try { await this.call(id, { command: "health" }); host.status = "connected"; host.error = undefined }
    catch(error){host.status="unavailable";host.error=String(error)}
    this.persist(host)
    if (host.status === "connected") this.connected(id)
    return this.catalog()
  }
  async update(id: string, version: string, activate: (binary: string) => Promise<void>) {
    const host=this.host(id)
    if(this.updating.has(id))throw new Error("This device is already updating")
    if(this.store.runtimeTurns().some(run=>run.hostId===id&&activeRun(run.state)))throw new Error("Stop or reconcile this device's active work before updating")
    this.updating.add(id)
    try {
      const result = await this.call<{ codex: string }>(id, { command: "update", version })
      await activate(result.codex)
      this.persist({ ...this.host(id), deviceCodex: result.codex })
    } finally {this.updating.delete(id)}
    return this.catalog()
  }
  linkWorkspace(projectId: string, hostId: string, directory: string) {
    if (!this.store.db.prepare("SELECT 1 FROM projects WHERE id=?").get(projectId)) throw new Error("Project unavailable")
    const existing = this.store.db.prepare("SELECT directory FROM device_workspaces WHERE project_id=? AND host_id=?").get(projectId, hostId)
    if (existing && existing.directory !== directory) {
      const participants = this.store.db.prepare("SELECT p.account_id FROM participants p JOIN threads t ON t.id=p.thread_id WHERE t.project_id=?").all(projectId)
      if (participants.some(p => accountDevice(String(p.account_id))?.hostId === hostId)) throw new Error("This computer has participants in the existing folder. Keep their original workspace.")
      if (this.store.runtimeTurns().some(run => run.hostId === hostId && run.executionDirectory === existing.directory && activeRun(run.state))) throw new Error("Finish or reconcile active work before changing its folder.")
    }
    this.store.checkMappedProjectFolder(projectId, { hostId, directory })
    this.store.db.prepare("INSERT INTO device_workspaces VALUES (?,?,?) ON CONFLICT(project_id,host_id) DO UPDATE SET directory=excluded.directory").run(projectId, hostId, directory)
  }
  async loginForward(hostId: string, port: number, onClose: () => void) {
    const ssh = this.ssh(this.host(hostId), "provider sign-in forwarding")
    const child = spawn("ssh", ["-T", "-o", "ControlMaster=no", "-o", "ControlPath=none", "-o", "ExitOnForwardFailure=yes", "-L", `127.0.0.1:${port}:127.0.0.1:${port}`,
      ...ssh.args, "printf 'helios-login-ready\\n'; cat >/dev/null"], { stdio: ["pipe", "pipe", "ignore"], env: ssh.env })
    child.stdin.on("error", () => {})
    let output = ""
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => { child.kill(); reject(new Error("SSH sign-in forwarding timed out")) }, 12_000)
      const failed = () => {
        clearTimeout(timer)
        reject(new Error(`Could not forward sign-in on port ${port}. Check the SSH connection and close any other sign-in using that port, then retry.`))
        onClose()
      }
      child.once("error", failed)
      child.once("exit", failed)
      child.stdout.on("data", chunk => {
        output = (output + String(chunk)).slice(-1024)
        if (output.includes("helios-login-ready\n")) { clearTimeout(timer); resolve() }
      })
    })
    return () => child.kill()
  }
  async tunnel(hostId: string, remotePort: number): Promise<number> {
    const key=`${hostId}:${remotePort}`, pending=this.connecting.get(key)
    if(pending)return pending
    const work=this.openTunnel(hostId,remotePort);this.connecting.set(key,work)
    try{return await work}finally{this.connecting.delete(key)}
  }
  private async openTunnel(hostId: string, remotePort: number) {
    const key=`${hostId}:${remotePort}`,old=this.tunnels.get(key);if(old)return old.port
    const listener=createServer();await new Promise<void>((resolve,reject)=>{listener.once("error",reject);listener.listen(0,"127.0.0.1",resolve)})
    const port=(listener.address() as {port:number}).port;await new Promise<void>(resolve=>listener.close(()=>resolve()))
    const host=this.host(hostId),ssh=this.ssh(host),child=spawn("ssh",["-N","-o","ExitOnForwardFailure=yes","-L",`127.0.0.1:${port}:127.0.0.1:${remotePort}`,...ssh.args],{stdio:"ignore",env:ssh.env})
    let ended=false;const failed=()=>{ended=true;if(this.tunnels.get(key)?.process===child)this.tunnels.delete(key)};child.on("exit",failed);child.on("error",failed)
    for(let attempt=0;attempt<80;attempt++) {
      if(ended)throw new Error("SSH tunnel failed; check the host key and authentication")
      const ready=await new Promise<boolean>(resolve=>{const socket=connect(port,"127.0.0.1");socket.on("connect",()=>{socket.destroy();resolve(true)});socket.on("error",()=>resolve(false))})
      if(ready){this.tunnels.set(key,{port,process:child});return port}
      await new Promise(resolve=>setTimeout(resolve,100))
    }
    child.kill();throw new Error("SSH tunnel timed out")
  }
  async preview(hostId: string, address: string) {
    if(this.host(hostId).transport==="lan")throw new Error("Not available for LAN devices yet: remote previews")
    const url=new URL(address);if(!["http:","https:"].includes(url.protocol)||!["localhost","127.0.0.1","[::1]"].includes(url.hostname))throw new Error("Remote previews require a loopback HTTP URL")
    if([...this.tunnels.entries()].some(([key,tunnel])=>key.startsWith(hostId+":")&&tunnel.port===Number(url.port)))return url.href
    const port=await this.tunnel(hostId,Number(url.port|| (url.protocol==="https:"?443:80)))
    url.hostname="127.0.0.1";url.port=String(port);return url.href
  }
  /** Why this computer cannot be removed, apart from its own device connection. Projects, imports, runs, and chats keep their computer until they are moved. */
  removalBlocker(id: string): string | undefined {
    if(this.updating.has(id))return "Wait for this device to finish updating"
    if(this.store.db.prepare("SELECT 1 FROM imports i JOIN threads t ON t.id=i.thread_id WHERE i.host=? LIMIT 1").get(id))return "This host owns linked source chats. Remove those links before removing the host."
    if(this.ownsWorkspaces(id))return "This host owns project workspaces"
    if(this.store.runtimeTurns().some(run=>run.hostId===id&&activeRun(run.state)))return "Stop or reconcile this device's active work before removing it"
    if(this.store.db.prepare("SELECT account_id FROM participants").all().some(row=>accountDevice(String(row.account_id))?.hostId===id))return "Chats still use this computer's accounts. Keep its connection to preserve their sessions."
    return undefined
  }
  remove(id: string) {if(this.store.db.prepare("SELECT 1 FROM devices WHERE host_id=?").get(id))throw new Error(this.host(id).transport==="lan"?"This device owns agent connections; keep its pairing to preserve session access":"This device owns agent connections; keep its SSH address to preserve session access");const blocker=this.removalBlocker(id);if(blocker)throw new Error(blocker);if(this.host(id).passwordSaved)this.savedPasswords.remove(id);this.store.db.prepare("DELETE FROM hosts WHERE id=?").run(id);this.passwords.delete(id);return this.catalog()}
  close() {this.passwords.clear();if(this.askpassDirectory)rmSync(this.askpassDirectory,{recursive:true,force:true});for(const tunnel of this.tunnels.values())tunnel.process.kill();this.tunnels.clear()}
}
