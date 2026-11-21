// Temporary adapter code only; native transcripts and credentials remain in their source store.
import { mkdtemp, mkdir, writeFile, realpath, rm, stat, readFile } from 'node:fs/promises'
import { tmpdir, homedir } from 'node:os'
import { join, dirname, resolve, relative, isAbsolute, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
let directory
try {
  if(process.platform!=='linux'||Number(process.versions.node.split('.')[0])<24)throw Error('Linux with Node 24+ is required')
  const chunks=[];for await(const chunk of process.stdin)chunks.push(chunk)
  const {modules,input}=JSON.parse(Buffer.concat(chunks).toString('utf8'))
  directory=await mkdtemp(join(tmpdir(),'helios-source-'))
  await writeFile(join(directory,'package.json'),'{"type":"module"}',{mode:0o600})
  for(const [path,source] of Object.entries(modules)){
    if(!/^(hub|src\/shared)\/[\w-]+\.ts$/.test(path))throw Error('Invalid adapter module')
    const destination=join(directory,path);await mkdir(dirname(destination),{recursive:true});await writeFile(destination,source,{mode:0o600})
  }
  const home=await realpath(input.home||process.env.CODEX_HOME||join(homedir(),'.codex'))
  const {CodexImporter}=await import(pathToFileURL(join(directory,'hub/codex-import.ts')).href)
  const provider=new CodexImporter(),found=await provider.discover(home)
  let result
  if(input.command==='discover')result={home,...found,capabilities:provider.capabilities,reason:'Exclusive source ownership cannot be verified; chats are history only.'}
  else if(input.command==='validate'){
    const selected=found.conversations.filter(chat=>input.keys.includes(chat.key))
    result={home,bindings:await Promise.all(selected.map(async chat=>({key:chat.key,...await provider.validateBinding(home,chat.key)})))}
  }
  else if(input.command==='read'){
    const candidate=found.conversations.find(chat=>chat.nativeId===input.nativeId)
    if(!candidate)throw Error('Original source transcript is no longer available')
    const history=await provider.read(home,candidate.key)
    if(history.nativeId!==input.nativeId)throw Error('Original source identity changed')
    result={home,...history}
  }else if(input.command==='image'){
    const candidate=found.conversations.find(chat=>chat.nativeId===input.nativeId)
    if(!candidate)throw Error('Original source transcript is unavailable')
    const root=await realpath(candidate.directory)
    if(typeof input.path!=='string'||!input.path||input.path.includes('\0'))throw Error('Invalid image path')
    const path=await realpath(resolve(root,input.path)),rel=relative(root,path),info=await stat(path)
    if(rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel)||!info.isFile()||info.size>8*1024*1024)throw Error('Image is outside the source project or exceeds 8 MB')
    const bytes=await readFile(path),type=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?'png':bytes[0]===255&&bytes[1]===216&&bytes[2]===255?'jpeg':['GIF87a','GIF89a'].includes(bytes.subarray(0,6).toString())?'gif':bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP'?'webp':null
    if(!type)throw Error('Only raster images can be displayed')
    result={home,image:`data:image/${type};base64,${bytes.toString('base64')}`}
  }else throw Error('Unsupported source operation')
  const encoded=JSON.stringify({result});if(Buffer.byteLength(encoded)>24*1024*1024)throw Error('Source response exceeds 24 MB; this chat cannot be displayed in full')
  process.stdout.write(encoded)
}catch(error){process.stdout.write(JSON.stringify({error:error.message}));process.exitCode=1}
finally{if(directory)await rm(directory,{recursive:true,force:true})}
