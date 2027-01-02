import { accountDevice } from "../src/shared/devices.ts"
import { pipeline } from "node:stream/promises"
import { Readable } from "node:stream"
import { SshPasswords } from "./sshPasswords.ts"
import { SshSignIns, sshAttention } from "./sshSignIn.ts"
import { sshAliases } from "./sshConfig.ts"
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
import type { Host, HostAttention, HostCatalog, HostInput } from "../src/shared/hosts.ts"
import { remoteRuntime } from "./remoteRuntime.ts"
import { activeRun } from "../src/shared/runtime.ts"
import { overlappingDirectories } from "./projectCommandRunner.ts"
import { git } from "./gitWorktree.ts"

type GitReply = { result: string | null } | { error: string; uncertain?: true }
type FileEditInput = { id?: string; directory: string; command: string; path?: unknown; expectedHash?: unknown; text?: unknown }

function gitOutcome(reply: GitReply | null) {
  // Older remote receipts stored a successful Git action as null.
  if (reply && "error" in reply) throw new Error(reply.error)
  // A pull request action returns its URL.
  return reply && typeof reply.result === "string" ? reply.result : null
}

const execute = promisify(execFile)
export const sshArgs = (target: string) => ["-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=8", "-o", "ServerAliveInterval=10", "-o", "ServerAliveCountMax=2", target]
const script = readFileSync(new URL("./remoteWorkspace.mjs", import.meta.url), "utf8")
const updateScript = readFileSync(new URL("./remoteUpdate.mjs", import.meta.url), "utf8")
const addressPattern = /^[a-zA-Z0-9_][a-zA-Z0-9_.@-]{0,200}$/
const attentionMessages: Record<HostAttention, string> = {
  hostKey: "Helios has not connected to this computer before. Review its host key to continue.",
  signIn: "Sign in needed. This computer refused a background connection.",
  keyChanged: "This computer’s host key has changed, so Helios will not connect. Review the change.",
}
export class Hosts {
  private updating = new Set<string>()
  private runningGit = new Set<string>()
  private savedPasswords: SshPasswords
  private passwords = new Map<string,string>()
  private askpassDirectory?: string
  private signIns = new SshSignIns(host => this.flag(host.id, "", "signIn"))
  private store: Store
  private connecting = new Map<string, Promise<number>>()
  private tunnels = new Map<string, { port: number; process: ChildProcess; close: () => void }>()
  connected: (hostId: string) => void = () => {}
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
    if(typeof password!=="string"||password.length>4096||/[\r\n\0]/.test(password))throw new Error("Invalid SSH password")
    if(password) { this.savedPasswords.save(id,password); this.passwords.set(id,password) }
    else { if(host.passwordSaved)this.savedPasswords.remove(id); this.passwords.delete(id) }
    this.persist({...host,passwordSaved:Boolean(password),status:"unchecked",error:undefined})
    return {configured:Boolean(password)}
  }
  aliases() {
    const saved = new Set(this.hosts().map(host => host.target))
    return sshAliases().filter(alias => addressPattern.test(alias) && !saved.has(alias))
  }
  private savedPassword(host: Host) {
    let password=this.passwords.get(host.id)
    if(!password && host.passwordSaved) {
      password=this.savedPasswords.read(host.id)
      if(!password)throw new Error("The saved SSH password is unavailable. Replace it in Devices settings.")
      this.passwords.set(host.id,password)
    }
    return password
  }
  ssh(host: Host) {
    const args=sshArgs(host.target)
    if(host.sshPort)args.unshift("-p",String(host.sshPort))
    const control=this.signIns.control(host)
    if(control)return {args:["-o","ControlMaster=no","-o",`ControlPath=${control}`,...args],env:process.env}
    const password=this.savedPassword(host)
    if(!password)return {args,env:process.env}
    if(!this.askpassDirectory){
      this.askpassDirectory=mkdtempSync(join(tmpdir(),"helios-askpass-"))
      writeFileSync(join(this.askpassDirectory,"askpass"),`#!/bin/sh\nprintf '%s\\n' "$HELIOS_SSH_PASSWORD"\n`,{mode:0o700})
    }
    args.unshift("-o","BatchMode=no","-o","PreferredAuthentications=password","-o","PubkeyAuthentication=no","-o","NumberOfPasswordPrompts=1")
    return {args,env:{...process.env,SSH_ASKPASS:join(this.askpassDirectory,"askpass"),SSH_ASKPASS_REQUIRE:"force",DISPLAY:"helios",HELIOS_SSH_PASSWORD:password}}
  }
  /** ssh arguments for a port forward. Over a shared sign-in connection the forward outlives its process, so call release when that ends. */
  forward(host: Host, forward: string[]) {
    const ssh=this.ssh(host),control=this.signIns.control(host)
    return {env:ssh.env,shared:Boolean(control),
      args:[...(control?[]:["-o","ControlMaster=no","-o","ControlPath=none"]),"-o","ExitOnForwardFailure=yes",...forward,...ssh.args],
      release:()=>{if(control)execFile("ssh",["-o",`ControlPath=${control}`,"-O","cancel",...forward,host.target],()=>{})}}
  }
  /** Records a refused background connection that only the user can resolve. */
  flag(id: string, message: string, attention=sshAttention(message)) {
    const host=this.hosts().find(host=>host.id===id)
    if(attention&&host)this.persist({...host,status:"unavailable",attention,error:attentionMessages[attention]})
  }
  /** Interactive sign-in, started by the user. With an address, moves the device there once its identity matches. */
  signIn(input: { id: string; action: unknown; prompt?: unknown; value?: unknown; address?: { target: string; sshPort?: number } }) {
    const host=this.host(input.id)
    if(input.action==="poll")return this.signIns.state(host.id)
    if(input.action==="cancel"){this.signIns.cancel(host.id);return this.signIns.state(host.id)}
    if(input.action==="answer")return this.signIns.answer(host.id,input.prompt,input.value)
    if(input.action!=="start")throw new Error("Unknown sign-in action")
    if(this.updating.has(host.id))throw new Error("Wait for this device to finish updating")
    const { address }=input
    if(address)this.checkAddress(address,host.id)
    const next: Host=address?{...host,target:address.target,sshPort:address.sshPort}:host
    // A saved password never goes to an address whose identity is unverified.
    return this.signIns.start(next,address?undefined:this.savedPassword(host),Boolean(address),async (finishProbe,current)=>{
      if(address){
        const paired = await this.verifyMove(next)
        if (!current()) throw new Error("The SSH connection ended before the address could be saved.")
        if (!paired && this.host(host.id).passwordSaved) this.password(host.id, "")
        for(const [key,tunnel] of this.tunnels)if(key.startsWith(host.id+":")){tunnel.close();this.tunnels.delete(key)}
        this.persist({...this.host(host.id),target:next.target,sshPort:next.sshPort})
        this.signIns.drop(host)
      }
      await this.probe(host.id, finishProbe)
      const { status,error }=this.host(host.id)
      if(status!=="connected")throw new Error(error??"The connection could not be confirmed.")
    })
  }
  private checkAddress(address: { target: string; sshPort?: number }, id: string) {
    if(typeof address.target!=="string"||!addressPattern.test(address.target))throw new Error("Enter an SSH alias or user@host.")
    if(address.sshPort!==undefined&&(!Number.isInteger(address.sshPort)||address.sshPort<1||address.sshPort>65535))throw new Error("Invalid SSH port")
    if(this.hosts().some(h=>h.id!==id&&h.target===address.target&&h.sshPort===address.sshPort))throw new Error("This SSH address is already saved. Edit its existing connection.")
  }
  /** Reads the new address's identity before anything is saved. Reading never installs or starts a service there. */
  private async verifyMove(host: Host) {
    const row=this.store.db.prepare("SELECT data FROM devices WHERE host_id=?").get(host.id)
    if(!row){
      if(this.ownsWorkspaces(host.id)||this.ownsImports(host.id))throw new Error("Connect this device’s agents at its current address first, so Helios can recognize it at a new one.")
      return false
    }
    const reply=await this.remoteReply<string|null>(host,{command:"deviceIdentity",coordinatorId:this.store.hubId})
    if("error" in reply)throw new Error(reply.error)
    if(!reply.result)throw new Error("Could not read a Helios device at this address. The original address is unchanged. Check that its device service is running.")
    if(reply.result!==(JSON.parse(String(row.data)) as { deviceId: string }).deviceId)throw new Error("This address belongs to a different device. The original address is unchanged.")
    return true
  }
  private ownsImports(id: string) { return Boolean(this.store.db.prepare("SELECT 1 FROM imports i JOIN threads t ON t.id=i.thread_id WHERE i.host=? LIMIT 1").get(id)) }
  save(input: HostInput) {
    if(this.updating.has(input.id))throw new Error("Wait for this device to finish updating")
    if (!/^[\w-]{1,100}$/.test(input.id) || typeof input.name!=="string" || !input.name.trim() || input.name.length>80 || !addressPattern.test(input.target) || ![input.node,input.codex].every(p=>typeof p==="string"&&(p===""||p==="node"||p==="codex"||p.startsWith("/"))&&!/[\r\n\0]/.test(p))) throw new Error("Enter an SSH alias and valid port; executable overrides must be absolute paths")
    if(input.sshPort!==undefined&&(!Number.isInteger(input.sshPort)||input.sshPort<1||input.sshPort>65535))throw new Error("Invalid SSH port")
    const old = this.hosts().find(h=>h.id===input.id)
    if(old && (old.target!==input.target || old.sshPort!==input.sshPort)) throw new Error("Sign in at the new address to change it.")
    if(!old && this.hosts().some(h=>h.target===input.target&&h.sshPort===input.sshPort)) throw new Error("This SSH address is already saved. Edit its existing connection.")
    this.persist({passwordSaved:old?.passwordSaved,deviceCodex:old?.codex===input.codex ? old?.deviceCodex : undefined,id:input.id,name:input.name,target:input.target,node:input.node,codex:input.codex,sshPort:input.sshPort,status:"unchecked"}); return this.catalog()
  }
  private persist(host: Host) { this.store.db.prepare("INSERT INTO hosts VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data").run(host.id,JSON.stringify(host)) }
  async call<T>(hostId: string, input: Record<string,unknown>, body?: Readable): Promise<T> {
    const host=this.host(hostId)
    const reply = await this.remoteReply<T>(host, input, body)
    if ("error" in reply) throw new Error(`SSH ${host.name}: ${reply.error}`)
    return reply.result
  }
  private async remoteReply<T>(host: Host, input: Record<string, unknown>, body?: Readable): Promise<{ result: T } | { error: string }> {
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
    if(!["project_file","project_pdf","project_office","project_model","project_files","project_search","project_changes","project_history","project_branches","project_branch_prs","project_diff","project_git_action","chat_image"].includes(input.command))throw new Error("Unsupported workspace operation")
    const request = { ...input, directory: location.directory }
    if (location.hostId === "local") {
      if (input.command === "project_git_action") throw new Error("Use the local Git action endpoint.")
      const helper = fileURLToPath(new URL("./remoteWorkspace.mjs", import.meta.url))
      const encoded = Buffer.from(JSON.stringify({ ...request, restrictRoot: true })).toString("base64")
      const { stdout } = await execute(process.execPath, [helper, encoded], {
        timeout: 30_000, maxBuffer: 40 * 1024 * 1024, env: { ...process.env, HELIOS_HUB_TOKEN: undefined },
      }).catch((error: { stdout?: string }) => {
        if (!error.stdout) throw new Error("Could not read the selected folder.")
        return { stdout: error.stdout }
      })
      const reply = JSON.parse(stdout)
      if ("error" in reply) throw new Error(reply.error)
      return reply.result
    }
    if (input.command === "project_git_action" && (input.action as { kind?: string } | undefined)?.kind !== "prContext") {
      return this.write(location, input, () => this.remoteReply<string | null>(this.host(location.hostId), request), checkGit)
    }
    return this.call(location.hostId, request)
  }
  async editFile(location: {hostId: string; directory: string}, input: FileEditInput, check: (directory: string) => void) {
    const { hostId } = location
    const local = hostId === "local"
    const directory = local ? await realpath(location.directory) : location.directory
    const request = { directory, command: input.command, path: input.path, expectedHash: input.expectedHash }
    const call = async <T>(text?: string): Promise<{ result: T } | { error: string }> => {
      if (!local) return this.remoteReply<T>(this.host(hostId), request, text === undefined ? undefined : Readable.from([text]))
      const env = { ...process.env }
      delete env.HELIOS_HUB_TOKEN
      const scriptPath = fileURLToPath(new URL("./remoteWorkspace.mjs", import.meta.url))
      const child = execute(process.execPath, [scriptPath, Buffer.from(JSON.stringify(request)).toString("base64")], { env, timeout: 30_000 })
      child.child.stdin?.on("error", () => {})
      child.child.stdin?.end(text)
      return JSON.parse((await child).stdout)
    }
    if (input.command === "project_edit_file") {
      const reply = await call<{text: string; hash: string}>()
      if ("error" in reply) throw new Error(reply.error)
      return reply.result
    }
    const { text, expectedHash } = input
    if (input.command !== "project_save_file" || typeof text !== "string" || Buffer.byteLength(text) > 128 * 1024 ||
        typeof expectedHash !== "string" || !/^[a-f0-9]{64}$/.test(expectedHash)) throw new Error("Invalid file save or the edit exceeds 128 KB.")
    const checkout = local ? await git(directory, ["rev-parse", "--show-toplevel"]).then(path => path.trimEnd(), () => directory) : directory
    const receipt = { ...request, id: input.id, contentHash: createHash("sha256").update(text).digest("hex") }
    return this.write({ hostId, directory: checkout }, receipt, async () => {
      try { return await call<string>(text) }
      catch (error) {
        return { uncertain: true, error: `The save could not be confirmed. Check the file and review the operation in Settings → Devices. ${error instanceof Error ? error.message : String(error)}` }
      }
    }, () => check(checkout))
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
  /** Runs a workspace change under its checkout lock and keeps a receipt until its outcome is known. */
  async write(location: { hostId: string; directory: string }, input: { id?: string },
    call: () => Promise<GitReply>, check?: () => void) {
    const id = input.id
    if (typeof id !== 'string' || !/^[-\w]{1,120}$/.test(id)) throw new Error("Missing operation identity")
    const digest=createHash('sha256').update(JSON.stringify({location,input})).digest('hex')
    const old=this.store.db.prepare("SELECT * FROM host_commands WHERE id=?").get(id)
    if (old) {
      if (old.digest !== digest) throw new Error("Operation identity reused")
      if (old.state === 'pending') throw new Error(this.runningGit.has(id) ? "This workspace operation is still running." : "Review this workspace operation in Settings → Devices.")
      return gitOutcome(JSON.parse(String(old.result)))
    }
    const lock = this.gitLock(location.directory, location.hostId)
    if (lock === "busy") throw new Error("Wait for the active workspace operation to finish.")
    if (lock === "uncertain") throw new Error("Review the previous workspace operation in Settings → Devices.")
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
  async probe(id: string, finishProbe?: () => void) {
    const host=this.host(id)
    try { await this.call(id, { command: "health" }); host.status = "connected"; host.error = undefined; host.attention = undefined }
    catch(error){host.status="unavailable";host.attention=sshAttention(String(error));host.error=host.attention?attentionMessages[host.attention]:String(error)}
    // Reject stale sign-ins and release any temporary control socket before publishing the result.
    finishProbe?.()
    this.persist(host)
    if (host.status === "connected") this.connected(id)
    return this.catalog()
  }
  async update(id: string, version: string, activate: (binary: string) => Promise<void>) {
    this.host(id)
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
    const ssh = this.forward(this.host(hostId), ["-L", `127.0.0.1:${port}:127.0.0.1:${port}`])
    const child = spawn("ssh", ["-T", ...ssh.args, "printf 'helios-login-ready\\n'; cat >/dev/null"], { stdio: ["pipe", "pipe", "ignore"], env: ssh.env })
    child.once("close", ssh.release)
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
    const host=this.host(hostId),ssh=this.forward(host,["-L",`127.0.0.1:${port}:127.0.0.1:${remotePort}`])
    // Over a shared connection, ssh -N exits at once; a waiting command keeps the tunnel's process as its lifetime.
    const child=spawn("ssh",ssh.shared?["-T",...ssh.args,"cat >/dev/null"]:["-N",...ssh.args],{stdio:["pipe","ignore","pipe"],env:ssh.env})
    child.stdin.on("error",()=>{})
    child.once("close",ssh.release)
    let stderr="",ended=false,opened=false,closing=false,logged=false
    const secret=ssh.env.HELIOS_SSH_PASSWORD
    const tail=()=>((secret?stderr.replaceAll(secret,"[redacted]"):stderr).replace(/\s+/g," ").trim())
    child.stderr.on("data",chunk=>{stderr=(stderr+String(chunk)).slice(-512)})
    const closed=new Promise<void>(resolve=>{
      child.once("close",(code,signal)=>{
        if(opened&&!closing&&!logged){
          logged=true
          const exit=signal?`signal ${signal}`:code!==null?`code ${code}`:"unknown exit"
          const detail=tail()
          process.stderr.write(`SSH tunnel to ${host.name}:${remotePort} closed unexpectedly (${exit})${detail?`: ${detail}`:""}\n`)
        }
        resolve()
      })
    })
    const failed=(error?:Error)=>{
      ended=true
      if(this.tunnels.get(key)?.process===child)this.tunnels.delete(key)
      if(error&&opened&&!closing&&!logged){
        logged=true
        const detail=tail()
        process.stderr.write(`SSH tunnel to ${host.name}:${remotePort} closed unexpectedly (${error.message})${detail?`: ${detail}`:""}\n`)
      }
    }
    child.on("exit",()=>failed());child.on("error",error=>failed(error))
    for(let attempt=0;attempt<80;attempt++) {
      if(ended){
        await Promise.race([closed,new Promise(resolve=>setTimeout(resolve,100))])
        const detail=tail()
        this.flag(hostId,detail)
        throw new Error(detail?`SSH tunnel failed: ${detail}`:"SSH tunnel failed; check the host key and authentication")
      }
      const ready=await new Promise<boolean>(resolve=>{const socket=connect(port,"127.0.0.1");socket.on("connect",()=>{socket.destroy();resolve(true)});socket.on("error",()=>resolve(false))})
      if(ready){opened=true;if(this.host(hostId).attention)this.persist({...this.host(hostId),status:"connected",error:undefined,attention:undefined});this.tunnels.set(key,{port,process:child,close:()=>{closing=true;child.kill()}});return port}
      await new Promise(resolve=>setTimeout(resolve,100))
    }
    closing=true;child.kill()
    const detail=tail()
    throw new Error(detail?`SSH tunnel timed out: ${detail}`:"SSH tunnel timed out")
  }
  async preview(hostId: string, address: string) {
    const url=new URL(address);if(!["http:","https:"].includes(url.protocol)||!["localhost","127.0.0.1","[::1]"].includes(url.hostname))throw new Error("Remote previews require a loopback HTTP URL")
    if([...this.tunnels.entries()].some(([key,tunnel])=>key.startsWith(hostId+":")&&tunnel.port===Number(url.port)))return url.href
    const port=await this.tunnel(hostId,Number(url.port|| (url.protocol==="https:"?443:80)))
    url.hostname="127.0.0.1";url.port=String(port);return url.href
  }
  remove(id: string) {if(this.store.db.prepare("SELECT 1 FROM devices WHERE host_id=?").get(id))throw new Error("This device owns agent connections. Keep it to preserve session access, or edit its address.");if(this.updating.has(id))throw new Error("Wait for this device to finish updating");if(this.ownsImports(id))throw new Error("This host owns linked source chats. Remove those links before removing the host.");if(this.ownsWorkspaces(id))throw new Error("This host owns project workspaces");if(this.host(id).passwordSaved)this.savedPasswords.remove(id);this.signIns.cancel(id);this.signIns.drop(this.host(id));this.store.db.prepare("DELETE FROM hosts WHERE id=?").run(id);this.passwords.delete(id);return this.catalog()}
  close() {this.signIns.close();this.passwords.clear();if(this.askpassDirectory)rmSync(this.askpassDirectory,{recursive:true,force:true});for(const tunnel of this.tunnels.values())tunnel.close();this.tunnels.clear()}
}
