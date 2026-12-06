import { devicePlatform, isAbsoluteDevicePath } from "../src/shared/devicePaths.ts"
import { execFile } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import { remoteFiles } from "./remotePackage.ts"
import { remoteRuntime } from "./remoteRuntime.ts"
import { type Hosts } from "./hosts.ts"
import { Conflict, type Store } from "./store.ts"
import type { ImportCandidate, ImportedHistory, RemoteSource, RemoteDiscovery } from "../src/shared/imports.ts"
import { validateProjects } from "../src/shared/hub.ts"
const script = remoteFiles(["hub/remoteImport.mjs"])["hub/remoteImport.mjs"]
const modulePaths=["hub/database.ts","hub/sqlite_bridge.py","hub/codexImport.ts","hub/codexIndex.ts","hub/codexHistory.ts","hub/codexItems.ts","src/shared/chatImages.ts","src/shared/runtime.ts"]
const modules=remoteFiles(modulePaths)
import type { Devices } from "./devices.ts"
export class RemoteImports {
  private store:Store
  private hosts:Hosts
  readonly devices?: Devices
  constructor(store:Store,hosts:Hosts,devices?:Devices){this.store=store;this.hosts=hosts;this.devices=devices;store.db.exec("CREATE TABLE IF NOT EXISTS remote_sources(id TEXT PRIMARY KEY,host_id TEXT NOT NULL,home TEXT NOT NULL,UNIQUE(host_id,home)); CREATE TABLE IF NOT EXISTS remote_source_transcripts(thread_id TEXT PRIMARY KEY,artifact TEXT NOT NULL)")}
  sources():RemoteSource[]{return this.store.db.prepare("SELECT * FROM remote_sources ORDER BY rowid").all().map(r=>({id:String(r.id),hostId:String(r.host_id),home:String(r.home)}))}
  private source(id:string){const source=this.sources().find(s=>s.id===id);if(!source)throw new Error("Remote source unavailable");return source}
  private async call<T>(hostId:string,input:Record<string,unknown>):Promise<T>{
    const host=this.hosts.host(hostId)
    return new Promise((resolve,reject)=>{
      const ssh=this.hosts.ssh(host, "chat imports")
      const child=execFile("ssh",[...ssh.args,remoteRuntime(host.node,["--input-type=module","-e",script])],{env:ssh.env,timeout:60_000,maxBuffer:25*1024*1024},(error,stdout)=>{
        try{const data=JSON.parse(stdout);if(data.error)throw new Error(data.error);if(error)throw new Error("SSH adapter interrupted");resolve(data.result as T)}
        catch(failure){reject(new Error(`Source unavailable on ${host.name}. ${failure instanceof SyntaxError?"Check SSH connectivity and the Node executable.":failure instanceof Error?failure.message:"Read failed."}`))}
      })
      child.stdin?.on("error",()=>{});child.stdin?.end(JSON.stringify({modules,input}))
    })
  }
  async discover(input:{sourceId?:string;hostId?:string;home?:string}):Promise<RemoteDiscovery>{
    const saved=input.sourceId?this.source(input.sourceId):undefined
    const hostId=saved?.hostId??input.hostId,home=saved?.home??input.home??""
    if(typeof hostId!=="string"||typeof home!=="string"||(home&&(!isAbsoluteDevicePath(home,devicePlatform(this.devices?.platformOf(hostId)))||home.includes("\0"))))throw new Error("Select a source computer and an absolute Codex home, or leave home blank to detect it")
    const found=await this.call<Omit<RemoteDiscovery,"source">&{home:string}>(hostId,{command:"discover",home})
    if(saved&&found.home!==saved.home)throw new Error("The source account location changed; add it as a separate source")
    const id=createHash("sha256").update(`${hostId}\0${found.home}`).digest("hex")
    this.store.db.prepare("INSERT OR IGNORE INTO remote_sources VALUES (?,?,?)").run(id,hostId,found.home)
    return {...found,source:{id,hostId,home:found.home}}
  }
  async image(id:string,path:string){
    const source=this.store.db.prepare("SELECT i.* FROM imports i JOIN threads t ON t.id=i.thread_id WHERE i.thread_id=? AND i.host<>'local'").get(id)
    if(!source)throw new Error("Remote source link unavailable")
    const result=await this.call<{home:string;image:string}>(String(source.host),{command:"image",home:String(source.home),nativeId:String(source.native_id),path})
    if(result.home!==source.home)throw new Error("Source identity changed")
    return result.image
  }
  async read(id:string){
    const source=this.store.db.prepare("SELECT i.* FROM imports i JOIN threads t ON t.id=i.thread_id WHERE i.thread_id=? AND i.host<>'local'").get(id)
    if(!source)throw new Error("Remote source link unavailable")
    if (source.archive) return JSON.parse(this.store.artifact(String(source.archive)).toString()) as { turns: ImportedHistory["turns"]; gaps: string[] }
    try {
      const history=await this.call<ImportedHistory & {home:string}>(String(source.host),{command:"read",home:String(source.home),nativeId:String(source.native_id)})
      if(history.home!==source.home||history.nativeId!==source.native_id)throw new Error("Source identity changed; the original link was preserved")
      const transcript = {turns:history.turns,gaps:[...history.gaps,"Attachments outside the original project or embedded transcript are unavailable."]}
      const artifact = this.store.putArtifact(Buffer.from(JSON.stringify(transcript)))
      this.store.db.prepare("INSERT INTO remote_source_transcripts VALUES (?,?) ON CONFLICT(thread_id) DO UPDATE SET artifact=excluded.artifact").run(id, artifact)
      return { ...transcript, accountId: this.devices?.accounts().find(account => account.hostId === source.host && account.home === source.home && !account.error)?.id }
    } catch (error) {
      const cached = this.store.db.prepare("SELECT artifact FROM remote_source_transcripts WHERE thread_id=?").get(id)
      if (!cached) throw error
      const transcript = JSON.parse(this.store.artifact(String(cached.artifact)).toString()) as { turns: ImportedHistory["turns"]; gaps: string[] }
      return { ...transcript, gaps: [...transcript.gaps, "Showing the last available source transcript."] }
    }
  }
  async link(input:{sourceId:string;projectId:string;keys:string[];expectedRevision:number}){
    if(!Number.isSafeInteger(input.expectedRevision)||!Array.isArray(input.keys)||!input.keys.length||input.keys.length>20||!input.keys.every(k=>typeof k==='string'&&/^[a-f0-9]{64}$/.test(k)))throw new Error("Select up to 20 source chats")
    const {source,conversations}=await this.discover({sourceId:input.sourceId})
    const selected:ImportCandidate[]=input.keys.map(key=>{const chat=conversations.find(c=>c.key===key);if(!chat)throw new Error("A selected source chat is unavailable; discover again");return chat})
    const validation=await this.call<{home:string;bindings:{key:string;continuation:string;reason:string}[]}>(source.hostId,{command:"validate",home:source.home,keys:input.keys})
    if(validation.home!==source.home||input.keys.some(key=>!validation.bindings.some(b=>b.key===key&&b.continuation==='history-only')))throw new Error("A selected source transcript is unavailable or unsupported. No chats were linked.")
    const db=this.store.db;db.exec("BEGIN IMMEDIATE")
    try{
      if(this.store.snapshot().revision!==input.expectedRevision)throw new Conflict("Workspace changed while linking chats; reconnect before retrying")
      if(!db.prepare("SELECT 1 FROM projects WHERE id=?").get(input.projectId))throw new Error("Choose an existing Helios project")
      for(const chat of selected){
        const id=`codex-${createHash('sha256').update(`${source.hostId}\0${source.home}\0${chat.nativeId}`).digest('hex')}`
        if(this.store.runtimeTurns().some(run=>run.threadId===id))throw new Error("This native chat already has managed work")
        const thread={id,title:chat.title,mode:"plan",turns:[],files:[],updatedAt:chat.updatedAt}
        this.store.writeThread({ ...thread, mode: "plan" }, input.projectId)
        db.prepare("INSERT INTO imports(thread_id,provider,host,home,native_id,archive,gaps,parent_native_id) VALUES (?,?,?,?,?,'',?,?) ON CONFLICT(thread_id) DO UPDATE SET gaps=excluded.gaps,parent_native_id=excluded.parent_native_id").run(id,"codex",source.hostId,source.home,chat.nativeId,JSON.stringify(chat.gaps),chat.parentNativeId??null)
      }
      const snapshot=this.store.snapshot();validateProjects(snapshot.projects)
      if(Buffer.byteLength(JSON.stringify(snapshot))>24*1024*1024)throw new Error("Workspace is too large; link fewer chats")
      db.prepare("INSERT INTO events(command_id,kind,payload,created_at) VALUES (?,?,?,?)").run(randomUUID(),"codex.linked",this.store.projectIdsPayload(),Date.now())
      db.exec("COMMIT");return this.store.snapshot()
    }catch(error){db.exec("ROLLBACK");throw error}
  }
}
