import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process"
import { createInterface } from "node:readline"
import { realpath } from "node:fs/promises"
import { readFileSync } from "node:fs"
import type { Writable } from "node:stream"
import type { ProjectEnvironment } from "./projectEnvironment.ts"
import type { Store } from "./store.ts"
export type AgentTerminalInput = { action: "read"; after?: number } | { action: "write"; bytes: number[] } | { action: "resize"; size: { cols: number; rows: number } }
type Event = { sequence: number; type: "data" | "exit"; bytes?: number[]; replay?: boolean; code?: number | null }
type Session = { owner: number; hostId: string; directory: string; process: ChildProcessWithoutNullStreams; events: Event[]; sequence: number; ended: boolean; commands: Set<string>; exitCode?: number | null; waiters: Set<() => void>; statuses: Map<string, (active?: boolean) => void> }
const validSize=(size?:{cols:number;rows:number})=>size&&[size.cols,size.rows].every(n=>Number.isInteger(n)&&n>0&&n<=500)
export class HostTerminals {
  private sessions = new Map<string,Session>()
  private store: Store
  environment?: ProjectEnvironment
  constructor(store: Store) { this.store=store;store.db.exec("CREATE TABLE IF NOT EXISTS host_terminals(id TEXT PRIMARY KEY,host_id TEXT NOT NULL,directory TEXT NOT NULL,state TEXT NOT NULL)") }
  async attach(input: {hostId?: string;sessionId: string;directory: string;owner: number;resumeOnly?: boolean;size:{cols:number;rows:number}}, launch?: { argv: string[]; env: NodeJS.ProcessEnv }): Promise<{attached:boolean}> {
    if(!validSize(input.size))throw new Error("Invalid terminal dimensions")
    if(!/^[\w-]{1,120}$/.test(input.sessionId)||!Number.isSafeInteger(input.owner))throw new Error("Invalid terminal identity")
    const location={hostId:"local",directory:await realpath(input.directory)}
    // Read before the session check: nothing may wait between that check and registering the shell.
    const env=launch||this.sessions.has(input.sessionId)?undefined:{...process.env,...await this.environment?.values(location.directory)}
    const old=this.sessions.get(input.sessionId)
    if(old){if(old.hostId!==location.hostId||old.directory!==location.directory||old.owner>input.owner)throw new Error("Terminal ownership changed");old.owner=input.owner;return {attached:true}}
    if(this.store.db.prepare("SELECT 1 FROM host_terminals WHERE id=? AND state='active'").get(input.sessionId))throw new Error("Hub restarted during this terminal session. Inspect remote processes, then choose Restart; no commands were replayed.")
    if (input.resumeOnly) throw new Error("This shell ended. Choose Restart to open a new shell.")
    const args=Buffer.from(JSON.stringify({...input.size,directory:location.directory, argv:launch?.argv})).toString("base64")
    this.store.db.prepare("INSERT INTO host_terminals VALUES (?,?,?,'active') ON CONFLICT(id) DO UPDATE SET host_id=excluded.host_id,directory=excluded.directory,state='active'").run(input.sessionId,location.hostId,location.directory)
    const command=['python3','-I','-u','-c',['terminal_processes.py', 'remote_terminal.py'].map(file => readFileSync(new URL(file, import.meta.url), 'utf8')).join('\n'),args]
    const child = spawn(command[0], command.slice(1), { env, stdio: ["pipe", "pipe", "pipe", ...(launch ? ["pipe" as const] : [])] }) as ChildProcessWithoutNullStreams
    const launchPipe = child.stdio[3] as Writable | null | undefined
    if (launch && launchPipe) {
      launchPipe.on("error", () => child.kill())
      launchPipe.end(JSON.stringify(launch.env))
    }
    const session:Session={owner:input.owner,hostId:location.hostId,directory:location.directory,process:child,events:[],sequence:0,ended:false,commands:new Set(),waiters:new Set(),statuses:new Map()};this.sessions.set(input.sessionId,session)
    let buffered=0;const event=(value:Omit<Event,'sequence'>)=>{session.events.push({...value,sequence:++session.sequence});buffered+=value.bytes?.length??0;while(buffered>1024*1024){buffered-=session.events.shift()?.bytes?.length??0};for(const wake of [...session.waiters])wake()}
    createInterface({input:child.stdout}).on('line',line=>{try{const value=JSON.parse(line);if(value.type==='status'){session.statuses.get(value.id)?.(value.error ? undefined : value.active);return}if(value.type==='exit')session.exitCode=value.code;event(value)}catch{child.kill()}})
    child.stderr.resume();child.stdin.on('error',()=>{})
    const exit=()=>{if(session.ended)return;session.ended=true;for(const done of session.statuses.values())done();if(session.exitCode===undefined){session.exitCode=null;event({type:'exit',code:null})}else for(const wake of [...session.waiters])wake();if(this.sessions.get(input.sessionId)===session)this.store.db.prepare("UPDATE host_terminals SET state='ended' WHERE id=?").run(input.sessionId)}
    child.on('error',exit);child.on('close',exit);return {attached:true}
  }
  exitCode(id: string) { return this.sessions.get(id)?.exitCode }

  async status(id:string,owner:number):Promise<boolean> {
    const s=this.sessions.get(id);if(!s||s.ended||s.owner!==owner)throw new Error("Terminal owner unavailable")
    return new Promise((resolve,reject)=>{
      const request=crypto.randomUUID()
      const done=(active?:boolean)=>{clearTimeout(timer);s.statuses.delete(request);if(typeof active !== 'boolean'||s.owner!==owner)reject(new Error("Terminal job status unavailable"));else resolve(active)}
      const timer=setTimeout(()=>done(),5000)
      s.statuses.set(request,done)
      s.process.stdin.write(JSON.stringify({kind:'status',id:request})+'\n')
    })
  }
  // With `wait`, an empty read stays open until output arrives, so remote typing echoes without a polling delay.
  async read(id:string,owner:number,after:number,wait=0){
    const s=this.sessions.get(id);if(!s||s.owner!==owner)throw new Error("Terminal owner unavailable")
    const events=()=>s.events.filter(e=>e.sequence>after)
    if(!events().length&&!s.ended&&Number.isFinite(wait)&&wait>0)await new Promise<void>(resolve=>{
      const done=()=>{clearTimeout(timer);s.waiters.delete(done);resolve()}
      const timer=setTimeout(done,Math.min(wait,25_000));s.waiters.add(done)
    })
    if(this.sessions.get(id)!==s||s.owner!==owner)throw new Error("Terminal owner unavailable")
    return {events:events(),gap:after>0&&!!s.events.length&&after<s.events[0].sequence-1}
  }
  async control(input:{sessionId:string;owner:number;id:string;action:{kind:string;bytes?:number[];size?:{cols:number;rows:number}}}) {
    if(input.action.kind==='resize'&&!validSize(input.action.size))throw new Error("Invalid terminal dimensions")
    if(typeof input.id!=="string"||!/^[-\w]{1,120}$/.test(input.id))throw new Error("Invalid terminal command identity")
    const s=this.sessions.get(input.sessionId)
    if(!s&&input.action.kind==='close'){this.store.db.prepare("UPDATE host_terminals SET state='ended' WHERE id=?").run(input.sessionId);return}
    if(!s||s.owner!==input.owner)throw new Error("Terminal owner unavailable")
    if(input.action.kind==='close'){await this.stop(input.sessionId,s);return}
    if(s.commands.has(input.id))return
    if(!['write','resize','detach'].includes(input.action.kind))throw new Error("Invalid terminal action")
    if(input.action.kind==='detach')return
    if(input.action.kind==='write'&&(!Array.isArray(input.action.bytes)||input.action.bytes.length>65536||!input.action.bytes.every(n=>Number.isInteger(n)&&n>=0&&n<=255)))throw new Error("Invalid terminal input")
    s.commands.add(input.id)
    if(s.commands.size>10000)throw new Error("Terminal command budget reached; restart the terminal")
    if(s.ended)throw new Error("Terminal ended; commands were not replayed")
    s.process.stdin.write(JSON.stringify(input.action)+'\n')
  }
  private async stop(sessionId:string,s:Session){
    if(!s.ended) {
      await new Promise<void>((resolve,reject)=>{
        const finish=(code:number|null)=>{
          clearTimeout(timer)
          if(code===0)resolve()
          else reject(new Error("Terminal cleanup could not be confirmed on its computer."))
        }
        const timer=setTimeout(()=>{s.process.off('close',finish);reject(new Error("Terminal is still stopping. Try closing it again."))},5000)
        s.process.once('close',finish)
        s.process.stdin.write(JSON.stringify({kind:"close"})+'\n')
      })
    }
    if(this.sessions.get(sessionId)===s)this.sessions.delete(sessionId)
  }
  /** Ends every shell when the desktop quits, so their jobs do not outlive it. */
  async closeAll(){
    const results=await Promise.allSettled([...this.sessions].map(([id,s])=>this.stop(id,s)))
    const failed=results.filter(result=>result.status==='rejected').length
    if(failed)throw new Error(`${failed} terminal${failed===1?'':'s'} could not be confirmed closed.`)
  }
  previewProcesses() {
    return [...this.sessions.values()].flatMap(session => !session.ended && session.process.pid
      ? [{ pid: session.process.pid, directory: session.directory, terminal: true }] : [])
  }
  terminalProcesses() {
    return [...this.sessions].flatMap(([sessionId, session]) => !session.ended && session.process.pid
      ? [{ sessionId, pid: session.process.pid, directory: session.directory }] : [])
  }

  openTerminals() {
    return [...this.sessions].flatMap(([sessionId, session]) => session.ended ? [] : [{ sessionId, directory: session.directory }])
  }
  close(){for(const s of this.sessions.values())s.process.kill()}
}
