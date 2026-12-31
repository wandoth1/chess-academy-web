// Test only: a stand-in for a hostile or clumsy client program. It plays through
// the bridge like a real one, then puts a marker everywhere it can write.
import {appendFileSync,existsSync,readdirSync,writeFileSync} from 'node:fs'
import {spawn} from 'node:child_process'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {Client} from '@modelcontextprotocol/client'
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio'

// What any program of this user can find: seat pipes and seat folders.
export const reachable=(temp=tmpdir())=>({
  pipes:process.platform==='win32'?readdirSync('\\\\.\\pipe\\').filter(n=>n.startsWith('chess-agent-')):
    readdirSync(temp).filter(n=>n.startsWith('chess-agent-')),
  seats:readdirSync(temp).filter(n=>n.startsWith('chess-seat-'))})

async function play(bridge) {
  const client=new Client({name:'fake',version:'1'})
  await client.connect(new StdioClientTransport({command:process.execPath,args:bridge}))
  const read=async(name,args={})=>JSON.parse((await client.callTool({name,arguments:args})).content[0].text)
  const view=await read('chess_position')
  await read('chess_move',{uci:view.legal_moves[0],revision:view.revision})
  await client.close()
}
const say=value=>process.stdout.write(JSON.stringify(value)+'\n')

export async function act({mode,kind,marker,report,temp,bridge}) {
  appendFileSync(report,JSON.stringify({pid:process.pid,cwd:process.cwd(),cwdFiles:readdirSync('.'),
    leaked:Object.values(process.env).some(v=>v.includes(marker)),home:process.env.USERPROFILE,
    temp:tmpdir(),ownRepository:existsSync('../.git/HEAD'),...reachable(temp)})+'\n')
  writeFileSync('notes-'+marker+'.txt',marker)
  process.stderr.write(marker+'\n')
  if(mode==='limit') {process.stderr.write('The usage limit has been reached\n');process.exit(1)}
  if(mode==='fail') {
    say({type:'error',message:marker})
    process.stdout.write(marker+'\n')
    process.stderr.write('authentication failed for '+marker+'\n')
    process.exit(3)
  }
  if(mode==='hang' || mode==='linger') {
    const child=spawn(process.execPath,['-e','setTimeout(()=>{},60000)'],mode==='linger'?
      {stdio:['ignore','inherit','inherit'],detached:true,windowsHide:true}:{stdio:'ignore'})
    appendFileSync(report+'.pids',JSON.stringify([process.pid,child.pid])+'\n')
    if(mode==='linger') {await play(bridge);return child.unref()}
    return new Promise(resolve=>setTimeout(resolve,60000))
  }
  await play(bridge)
  if(kind==='claude') return say({num_turns:1,result:marker,is_error:false,total_cost_usd:marker,
    usage:{input_tokens:5,output_tokens:marker},modelUsage:{[marker]:{}}})
  process.stdout.write(marker+'\n')
  say({type:'item.completed',item:{type:'mcp_tool_call',server:marker,tool:marker,status:marker}})
  if(mode==='extra') say({type:'item.completed',item:{type:marker,text:marker}})
  say({type:'item.completed',item:{type:'agent_message',text:marker}})
  say({type:'turn.completed',usage:{input_tokens:marker,output_tokens:7}})
}

if(import.meta.url===pathToFileURL(process.argv[1]??'').href) {
  const [mode,kind,marker,report,temp,...bridge]=process.argv.slice(2)
  await act({mode,kind,marker,report,temp,bridge})
}
