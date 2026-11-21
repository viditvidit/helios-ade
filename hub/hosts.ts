import { execFile, spawn, type ChildProcess } from "node:child_process"
import { promisify } from "node:util"
import { readFileSync } from "node:fs"
import { createServer, connect } from "node:net"
import { createHash } from "node:crypto"
import type { Store } from "./store.ts"
import type { Host, HostInput, WorkspaceLocation } from "../src/shared/hosts.ts"
import { CODEX_VERSION } from "./codex.ts"
const execute = promisify(execFile)
export const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'"
export const sshArgs = (target: string) => ["-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=8", "-o", "ServerAliveInterval=10", "-o", "ServerAliveCountMax=2", target]
const script = readFileSync(new URL("./remote-workspace.mjs", import.meta.url), "utf8")
export class Hosts {
  private store: Store
  private connecting = new Map<string, Promise<number>>()
  private tunnels = new Map<string, { port: number; process: ChildProcess }>()
  lost: (hostId: string) => void = () => {}
  constructor(store: Store) {
    this.store = store
    store.db.exec("CREATE TABLE IF NOT EXISTS hosts(id TEXT PRIMARY KEY,data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS workspace_locations(project_id TEXT PRIMARY KEY,host_id TEXT NOT NULL,directory TEXT NOT NULL); CREATE TABLE IF NOT EXISTS host_commands(id TEXT PRIMARY KEY,directory TEXT NOT NULL,digest TEXT NOT NULL,state TEXT NOT NULL,result TEXT)")
  }
  catalog() { return { hosts: this.hosts(), locations: this.locations(), pending: this.pending() } }
  hosts(): Host[] { return this.store.db.prepare("SELECT data FROM hosts ORDER BY rowid").all().map(row => JSON.parse(String(row.data))) }
  locations(): WorkspaceLocation[] { return this.store.db.prepare("SELECT l.*,p.directory AS local FROM workspace_locations l JOIN projects p ON p.id=l.project_id").all().map(r=>({projectId:String(r.project_id),localDirectory:String(r.local),hostId:String(r.host_id),directory:String(r.directory)})) }
  location(threadId: string) { const row=this.store.db.prepare("SELECT project_id FROM threads WHERE id=?").get(threadId); return this.locations().find(l=>l.projectId===row?.project_id) }
  host(id: string) { const host = this.hosts().find(h=>h.id===id); if(!host)throw new Error("SSH host unavailable"); return host }
  save(input: HostInput) {
    if (!/^[\w-]{1,100}$/.test(input.id) || typeof input.name!=="string" || !input.name.trim() || input.name.length>80 || !/^[a-zA-Z0-9_][a-zA-Z0-9_.@-]{0,200}$/.test(input.target) || ![input.node,input.codex].every(p=>typeof p==="string"&&p.startsWith("/")&&!p.includes("\n")) || !Number.isInteger(input.executorPort) || input.executorPort<1 || input.executorPort>65535 || (input.tokenFile!==undefined && (!input.tokenFile.startsWith("/") || input.tokenFile.includes("\n")))) throw new Error("Enter an SSH alias, absolute Node/Codex paths and a valid executor port")
    const old = this.hosts().find(h=>h.id===input.id)
    if(old && (["name","target","node","codex","executorPort","tokenFile"] as const).some(key=>old[key]!==input[key])) throw new Error("Create a new host identity to change its connection")
    this.persist({...input,status:"unchecked"}); return this.catalog()
  }
  private persist(host: Host) { this.store.db.prepare("INSERT INTO hosts VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data").run(host.id,JSON.stringify(host)) }
  async call<T>(hostId: string, input: Record<string,unknown>): Promise<T> {
    const host=this.host(hostId)
    try {
      const command=[host.node,"--input-type=module","-e",script,Buffer.from(JSON.stringify(input)).toString("base64")].map(quote).join(" ")
      const {stdout}=await execute("ssh",[...sshArgs(host.target),command],{timeout:30_000,maxBuffer:32*1024*1024})
      const result=JSON.parse(stdout); if(result.error)throw new Error(result.error); return result.result as T
    } catch(error) {
      const failure=error as {stdout?:string;stderr?:string;message?:string}
      let reason="Connection or operation failed"
      try {reason=JSON.parse(failure.stdout??"").error??reason} catch {reason=failure.stderr?.slice(-500)||(!failure.stdout?failure.message?.split("\n")[0]?.replace(/^Command failed:.*/, "Remote command failed"):reason)||reason}
      throw new Error(`SSH ${host.name}: ${reason}`)
    }
  }
  pending(): {id:string;directory:string}[] { return this.store.db.prepare("SELECT id,directory FROM host_commands WHERE state='pending'").all().map(r=>({id:String(r.id),directory:String(r.directory)})) }
  async operation(input: {id?:string;directory:string;command:string;[key:string]:unknown}) {
    const location=this.locations().find(l=>l.localDirectory===input.directory)
    if(!location)throw new Error("Remote workspace mapping unavailable")
    if(!["project_file","project_files","project_search","project_changes","project_branches","project_diff","project_git_action","chat_image"].includes(input.command))throw new Error("Unsupported workspace operation")
    const write=input.command==='project_git_action'
    const digest=createHash('sha256').update(JSON.stringify(input)).digest('hex')
    if(write){
      if(typeof input.id!=='string'||!/^[-\w]{1,120}$/.test(input.id))throw new Error("Missing operation identity")
      const old=this.store.db.prepare("SELECT * FROM host_commands WHERE id=?").get(input.id)
      if(old){if(old.digest!==digest)throw new Error("Operation identity reused");if(old.state==='pending')throw new Error("Remote outcome uncertain; inspect and reconcile in Settings");return JSON.parse(String(old.result))}
      if(this.pending().some(p=>p.directory===input.directory))throw new Error("Reconcile the previous remote operation in Settings first")
      this.store.db.prepare("INSERT INTO host_commands VALUES (?,?,?,'pending',NULL)").run(input.id,input.directory,digest)
    }
    const result=await this.call(location.hostId,{...input,directory:location.directory})
    if(write)this.store.db.prepare("UPDATE host_commands SET state='complete',result=? WHERE id=?").run(JSON.stringify(result??null),input.id!)
    return result
  }
  reconcile(id:string) { const old=this.store.db.prepare("SELECT directory FROM host_commands WHERE id=? AND state='pending'").get(id);if(!old)throw new Error("Operation is not awaiting reconciliation");this.store.db.prepare("UPDATE host_commands SET state='reconciled',result='null' WHERE id=?").run(id);return this.catalog() }
  async probe(id: string) {
    const host=this.host(id)
    try { const result=await this.credentials(id); if(result.version!==`codex-cli ${CODEX_VERSION}`)throw new Error(`Requires Codex ${CODEX_VERSION}; found ${result.version}`);host.status="connected";host.error=undefined }
    catch(error){host.status="unavailable";host.error=String(error)}
    this.persist(host);return this.catalog()
  }
  credentials(id: string) {const h=this.host(id);return this.call<{version:string;token?:string}>(id,{command:"probe",codex:h.codex,tokenFile:h.tokenFile})}
  async bind(projectId: string, hostId: string, directory: string) {
    if(typeof directory!=="string"||!directory.startsWith("/"))throw new Error("Use an absolute remote workspace path")
    this.host(hostId)
    const project=this.store.db.prepare("SELECT id FROM projects WHERE id=?").get(projectId);if(!project)throw new Error("Project unavailable")
    if(this.store.db.prepare("SELECT 1 FROM participants p JOIN threads t ON t.id=p.thread_id WHERE t.project_id=? AND p.native_id IS NOT NULL").get(projectId))throw new Error("This project has native sessions. Moving execution requires Phase 9; choose a new project for this host.")
    const checked=await this.call<{directory:string}>(hostId,{command:"verify",directory})
    // Recheck after SSH returns: a native session may have started in the meantime.
    if(this.store.db.prepare("SELECT 1 FROM runs r JOIN threads t ON t.id=r.thread_id WHERE t.project_id=?").get(projectId))throw new Error("Project execution has already started; the location was not changed")
    this.store.db.prepare("INSERT INTO workspace_locations VALUES (?,?,?) ON CONFLICT(project_id) DO UPDATE SET host_id=excluded.host_id,directory=excluded.directory").run(projectId,hostId,checked.directory)
    return this.catalog()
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
    const host=this.host(hostId),child=spawn("ssh",["-N","-o","ExitOnForwardFailure=yes","-L",`127.0.0.1:${port}:127.0.0.1:${remotePort}`,...sshArgs(host.target)],{stdio:"ignore"})
    let ended=false;const failed=()=>{ended=true;if(this.tunnels.get(key)?.process===child)this.tunnels.delete(key);if(remotePort===host.executorPort)this.lost(hostId)};child.on("exit",failed);child.on("error",failed)
    for(let attempt=0;attempt<80;attempt++) {
      if(ended)throw new Error("SSH tunnel failed; check the host key and authentication")
      const ready=await new Promise<boolean>(resolve=>{const socket=connect(port,"127.0.0.1");socket.on("connect",()=>{socket.destroy();resolve(true)});socket.on("error",()=>resolve(false))})
      if(ready){this.tunnels.set(key,{port,process:child});return port}
      await new Promise(resolve=>setTimeout(resolve,100))
    }
    child.kill();throw new Error("SSH tunnel timed out")
  }
  async preview(hostId: string, address: string) {
    const url=new URL(address);if(!["http:","https:"].includes(url.protocol)||!["localhost","127.0.0.1","[::1]"].includes(url.hostname))throw new Error("Remote previews require a loopback HTTP URL")
    if([...this.tunnels.entries()].some(([key,tunnel])=>key.startsWith(hostId+":")&&tunnel.port===Number(url.port)))return url.href
    const port=await this.tunnel(hostId,Number(url.port|| (url.protocol==="https:"?443:80)))
    url.hostname="127.0.0.1";url.port=String(port);return url.href
  }
  remove(id: string) {if(this.store.db.prepare("SELECT 1 FROM imports i JOIN threads t ON t.id=i.thread_id WHERE i.host=? LIMIT 1").get(id))throw new Error("This host owns linked source chats. Remove those links before removing the host.");if(this.locations().some(l=>l.hostId===id))throw new Error("This host owns project workspaces");this.store.db.prepare("DELETE FROM hosts WHERE id=?").run(id);return this.catalog()}
  close() {for(const tunnel of this.tunnels.values())tunnel.process.kill();this.tunnels.clear()}
}
