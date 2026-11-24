import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process"
import { createInterface } from "node:readline"
import { realpath } from "node:fs/promises"
import { readFileSync } from "node:fs"
import type { Hosts } from "./hosts.ts"
import { quote } from "./hosts.ts"
import type { Store } from "./store.ts"
type Event = { sequence: number; type: "data" | "exit"; bytes?: number[]; replay?: boolean; code?: number | null }
type Session = { owner: number; hostId: string; directory: string; process: ChildProcessWithoutNullStreams; events: Event[]; sequence: number; ended: boolean; commands: Set<string> }
const validSize=(size?:{cols:number;rows:number})=>size&&[size.cols,size.rows].every(n=>Number.isInteger(n)&&n>0&&n<=500)
export class HostTerminals {
  private sessions = new Map<string,Session>()
  private store: Store
  private hosts: Hosts
  private local: boolean
  constructor(store: Store, hosts: Hosts, local = false) { this.local=local;this.store=store;this.hosts=hosts;store.db.exec("CREATE TABLE IF NOT EXISTS host_terminals(id TEXT PRIMARY KEY,host_id TEXT NOT NULL,directory TEXT NOT NULL,state TEXT NOT NULL)") }
  async attach(input: {hostId?: string;sessionId: string;directory: string;owner: number;resumeOnly?: boolean;size:{cols:number;rows:number}}): Promise<{attached:boolean}> {
    if(!validSize(input.size))throw new Error("Invalid terminal dimensions")
    if(!/^[\w-]{1,120}$/.test(input.sessionId)||!Number.isSafeInteger(input.owner))throw new Error("Invalid terminal identity")
    const location=this.local ? {hostId:"local",directory:await realpath(input.directory)} : this.hosts.workspace(input.directory, input.hostId);if(!location)throw new Error("Remote terminal location unavailable")
    const old=this.sessions.get(input.sessionId)
    if(old){if(old.hostId!==location.hostId||old.directory!==location.directory||old.owner>input.owner)throw new Error("Terminal ownership changed");old.owner=input.owner;return {attached:true}}
    if(this.store.db.prepare("SELECT 1 FROM host_terminals WHERE id=? AND state='active'").get(input.sessionId))throw new Error("Hub restarted during this terminal session. Inspect remote processes, then choose Restart; no commands were replayed.")
    if (input.resumeOnly) throw new Error("This shell ended. Choose Restart to open a new shell.")
    if (!this.local) await this.hosts.call(location.hostId,{command:"verify",directory:location.directory})
    if(this.sessions.has(input.sessionId))return this.attach(input)
    const args=Buffer.from(JSON.stringify({...input.size,directory:location.directory})).toString("base64")
    this.store.db.prepare("INSERT INTO host_terminals VALUES (?,?,?,'active') ON CONFLICT(id) DO UPDATE SET host_id=excluded.host_id,directory=excluded.directory,state='active'").run(input.sessionId,location.hostId,location.directory)
    const command=['python3','-u','-c',['terminal_processes.py', 'remote_terminal.py'].map(file => readFileSync(new URL(file, import.meta.url), 'utf8')).join('\n'),args]
    const ssh=this.local ? undefined : this.hosts.ssh(this.hosts.host(location.hostId))
    const child=this.local ? spawn(command[0],command.slice(1),{stdio:'pipe'}) : spawn("ssh",[...ssh!.args,command.map(quote).join(' ')],{stdio:'pipe',env:ssh!.env})
    const session:Session={owner:input.owner,hostId:location.hostId,directory:location.directory,process:child,events:[],sequence:0,ended:false,commands:new Set()};this.sessions.set(input.sessionId,session)
    const event=(value:Omit<Event,'sequence'>)=>{session.events.push({...value,sequence:++session.sequence});while(session.events.reduce((n,e)=>n+(e.bytes?.length??0),0)>1024*1024)session.events.shift()}
    createInterface({input:child.stdout}).on('line',line=>{try{event(JSON.parse(line))}catch{child.kill()}})
    child.stderr.resume();child.stdin.on('error',()=>{})
    const exit=()=>{if(session.ended)return;session.ended=true;event({type:'exit',code:null});if(this.sessions.get(input.sessionId)===session)this.store.db.prepare("UPDATE host_terminals SET state='ended' WHERE id=?").run(input.sessionId)}
    child.on('error',exit);child.on('exit',exit);return {attached:true}
  }
  read(id:string,owner:number,after:number){const s=this.sessions.get(id);if(!s||s.owner!==owner)throw new Error("Terminal owner unavailable");return {events:s.events.filter(e=>e.sequence>after),gap:after>0&&!!s.events.length&&after<s.events[0].sequence-1}}
  async control(input:{sessionId:string;owner:number;id:string;action:{kind:string;bytes?:number[];size?:{cols:number;rows:number}}}) {
    if(input.action.kind==='resize'&&!validSize(input.action.size))throw new Error("Invalid terminal dimensions")
    if(typeof input.id!=="string"||!/^[-\w]{1,120}$/.test(input.id))throw new Error("Invalid terminal command identity")
    const s=this.sessions.get(input.sessionId)
    if(!s&&input.action.kind==='close'){this.store.db.prepare("UPDATE host_terminals SET state='ended' WHERE id=?").run(input.sessionId);return}
    if(!s||s.owner!==input.owner)throw new Error("Terminal owner unavailable")
    if(input.action.kind==='close'){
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
      if(this.sessions.get(input.sessionId)===s)this.sessions.delete(input.sessionId)
      return
    }
    if(s.commands.has(input.id))return
    if(!['write','resize','detach','close'].includes(input.action.kind))throw new Error("Invalid terminal action")
    if(input.action.kind==='detach')return
    if(input.action.kind==='write'&&(!Array.isArray(input.action.bytes)||input.action.bytes.length>65536||!input.action.bytes.every(n=>Number.isInteger(n)&&n>=0&&n<=255)))throw new Error("Invalid terminal input")
    s.commands.add(input.id)
    if(s.commands.size>10000)throw new Error("Terminal command budget reached; restart the terminal")
    if(s.ended)throw new Error("Terminal ended; commands were not replayed")
    s.process.stdin.write(JSON.stringify(input.action)+'\n')
  }
  get openCount() { return [...this.sessions.values()].filter(session => !session.ended).length }
  close(){for(const s of this.sessions.values())s.process.kill()}
}
