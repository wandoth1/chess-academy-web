// Private Site adapter. Sites must authenticate /mcp before forwarding here.
// This Worker deliberately exposes no external route and no game service.
import {createMcpHandler} from '@modelcontextprotocol/server'
import {probeServer} from '../probe-handler.mjs'

const mcp=createMcpHandler(probeServer,{logger:{debug(){},info(){},warn(){},error(){}}})
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}

export default {
  async fetch(request) {
    const url=new URL(request.url)
    if(url.pathname==='/' && request.method==='GET')
      return new Response('Chess Academy · prueba privada de lectura', {headers:{...headers,'Content-Type':'text/plain; charset=utf-8'}})
    if(url.pathname!=='/mcp' || url.search) return new Response(null,{status:404,headers})
    if(request.method!=='POST') return new Response(null,{status:405,headers:{...headers,Allow:'POST'}})
    const response=await mcp.fetch(request)
    const resultHeaders=new Headers(response.headers)
    for(const [name,value] of Object.entries(headers)) resultHeaders.set(name,value)
    return new Response(response.body,{status:response.status,headers:resultHeaders})
  }
}
