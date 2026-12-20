import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const root=fileURLToPath(new URL('./dist/',import.meta.url))
const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2','.wasm':'application/wasm','.txt':'text/plain; charset=utf-8'}
types['.webmanifest']='application/manifest+json'
types['.png']='image/png'
const server=createServer(async (req,res)=>{
  try {
    let url=decodeURIComponent(new URL(req.url,'http://localhost').pathname)
    if (url==='/') url='/index.html'
    const file=path.resolve(root,'.'+url)
    if (!file.startsWith(root) || !Object.hasOwn(types,path.extname(file))) throw Error()
    const bytes=await readFile(file)
    res.writeHead(200,{'Content-Type':types[path.extname(file)],'Cache-Control':'no-store'})
    res.end(bytes)
  } catch {res.writeHead(404);res.end('No encontrado')}
})
const port=Number(process.argv[2]??4179)
if (!Number.isInteger(port)||port<1024||port>65535) throw Error('Puerto local no válido')
server.listen(port,'127.0.0.1',()=>console.log('Local http://127.0.0.1:'+port+'/'))
let pending=''
process.stdin.setEncoding('utf8').on('data',chunk=>{
  const lines=(pending+chunk).split('\n')
  pending=lines.at(-1)
  if(lines.some(line=>line.trim()==='stop')) {
    process.stdin.destroy()
    server.close()
  }
})
