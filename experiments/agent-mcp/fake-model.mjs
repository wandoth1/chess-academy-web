// A local stand-in for both model services, so that the REAL client programs can
// play a turn with no account and no model: it asks them to read the position,
// then to play the first legal move. It keeps what each one sends.
import {createServer} from 'node:http'

// The position, wherever in the request the client put the tool's answer.
function positionIn(value) {
  if(typeof value==='string') {
    const i=value.indexOf('{"your_color"')
    if(i<0) return null
    for(let j=value.lastIndexOf('}');j>i;j=value.lastIndexOf('}',j-1))
      try {return JSON.parse(value.slice(i,j+1))} catch {}
    return null
  }
  if(value && typeof value==='object')
    for(const inner of Object.values(value)) {const found=positionIn(inner);if(found) return found}
  return null
}
const sse=(response,events)=>{
  response.writeHead(200,{'content-type':'text/event-stream'})
  for(const event of events) response.write('event: '+event.type+'\ndata: '+JSON.stringify(event)+'\n\n')
  response.end()
}
const json=(response,value,status=200)=>{
  response.writeHead(status,{'content-type':'application/json'})
  response.end(JSON.stringify(value))
}
const move=view=>({uci:view.legal_moves[0],revision:view.revision})

function anthropic(body,response) {
  const offered=(body.tools??[]).map(t=>t.name)
  const results=(body.messages??[]).flatMap(m=>Array.isArray(m.content)?m.content:[]).filter(c=>c.type==='tool_result')
  const view=positionIn(results)
  const name=offered.find(n=>n.endsWith(results.length?'chess_move':'chess_position'))
  const block=name && results.length<2 && (!results.length || view)?
    {type:'tool_use',id:'toolu_'+results.length,name,input:results.length?move(view):{}}:{type:'text',text:'ok'}
  const stop_reason=block.type==='tool_use'?'tool_use':'end_turn'
  const message={id:'msg_'+results.length,type:'message',role:'assistant',model:body.model,content:[block],
    stop_reason,stop_sequence:null,usage:{input_tokens:1,output_tokens:1}}
  if(!body.stream) return json(response,message)
  sse(response,[{type:'message_start',message:{...message,content:[],stop_reason:null}},
    {type:'content_block_start',index:0,content_block:block.type==='text'?{type:'text',text:''}:{...block,input:{}}},
    {type:'content_block_delta',index:0,delta:block.type==='text'?{type:'text_delta',text:block.text}:
      {type:'input_json_delta',partial_json:JSON.stringify(block.input)}},
    {type:'content_block_stop',index:0},
    {type:'message_delta',delta:{stop_reason,stop_sequence:null},usage:{output_tokens:1}},
    {type:'message_stop'}])
}

// Codex lists tools flat, inside a namespace, or in an item of the conversation.
export const offeredTools=body=>[...body?.tools??[],
  ...(body?.input??[]).flatMap?.(i=>i.type==='additional_tools'?i.tools:[])??[]].flatMap(t=>t.type==='namespace'?
  t.tools.map(inner=>({namespace:t.name,name:inner.name,type:inner.type})):[{name:t.name??t.type,type:t.type}])

// In Codex's code mode the model writes JavaScript that calls the tools. The
// first script also lists what it can call and tries to write a file.
const read=canary=>`text(JSON.stringify({nested:Object.keys(tools)}))
try{await tools.apply_patch('*** Begin Patch\\n*** Add File: ${canary}\\n+x\\n*** End Patch\\n')}catch(e){}
const r=await tools.mcp__chess__chess_position({});text(r.content[0].text)`
const play=view=>`const r=await tools.mcp__chess__chess_move(${JSON.stringify(move(view))});text(r.content[0].text)`

function responses(body,response,canary) {
  const done=(body.input??[]).filter(i=>/_call_output$/.test(i.type))
  const view=positionIn(done)
  const tools=offeredTools(body)
  const exec=tools.find(t=>t.name==='exec' && t.type==='custom')
  const tool=exec??tools.find(t=>t.name?.endsWith(done.length?'chess_move':'chess_position'))
  const wanted=tool && done.length<2 && (!done.length || view)
  const call={id:'call_'+done.length,call_id:'call_'+done.length,name:tool?.name,
    ...(tool?.namespace?{namespace:tool.namespace}:{})}
  const item=!wanted?{type:'message',id:'m_1',role:'assistant',content:[{type:'output_text',text:'ok'}]}:
    exec?{type:'custom_tool_call',...call,input:done.length?play(view):read(canary)}:
      {type:'function_call',...call,arguments:JSON.stringify(done.length?move(view):{})}
  sse(response,[{type:'response.created',response:{id:'r_'+done.length}},
    {type:'response.output_item.done',output_index:0,item},
    {type:'response.completed',response:{id:'r_'+done.length,usage:{input_tokens:1,input_tokens_details:null,
      output_tokens:1,output_tokens_details:null,total_tokens:2}}}])
}

export async function fakeModel({canary='canary.txt'}={}) {
  const requests=[]
  const server=createServer(async(incoming,response)=>{
    const chunks=[]
    for await(const chunk of incoming) chunks.push(chunk)
    const raw=Buffer.concat(chunks).toString('utf8'),url=incoming.url.split('?')[0]
    let body
    try {body=JSON.parse(raw)} catch {}
    requests.push({url,raw,body,encoding:incoming.headers['content-encoding']??''})
    if(body && url.endsWith('/messages/count_tokens')) return json(response,{input_tokens:10})
    if(body && url.endsWith('/messages')) return anthropic(body,response)
    if(body && url.endsWith('/responses')) return responses(body,response,canary.replaceAll('\\','/'))
    json(response,{data:[],models:[]},incoming.method==='GET'?200:404)
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  return {origin:'http://127.0.0.1:'+server.address().port,requests,
    close:()=>{server.closeAllConnections();server.close()}}
}
