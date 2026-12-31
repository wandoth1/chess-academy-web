import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Client,StreamableHTTPClientTransport} from '@modelcontextprotocol/client'
import worker from './dist/server/index.js'
import {fixture} from '../probe-handler.mjs'

test('solo la posición ficticia y ninguna ruta externa',async()=>{
  const origin='http://local.invalid'
  for(const path of ['/mcp-externo','/api/rooms','/anything'])
    assert.equal((await worker.fetch(new Request(origin+path))).status,404)
  const client=new Client({name:'readonly-test',version:'1'},{versionNegotiation:{mode:{pin:'2026-07-28'}}})
  const seen=[]
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp',origin),{
    fetch:async(url,init)=>{
      const response=await worker.fetch(new Request(url,init))
      seen.push(response.headers.get('cache-control'))
      return response
    }}))
  assert.deepEqual((await client.listTools()).tools.map(x=>x.name),['chess_position'])
  assert.deepEqual(JSON.parse((await client.callTool({name:'chess_position',arguments:{}})).content[0].text),fixture)
  const move=await client.callTool({name:'chess_move',arguments:{uci:'e7e6',revision:5}}).then(x=>x,e=>e)
  assert.ok(move instanceof Error || move.isError)
  assert.ok(seen.every(value=>value==='no-store'))
  await client.close()
})
