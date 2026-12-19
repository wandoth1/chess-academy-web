import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const root=new URL('../dist/',import.meta.url)
const read=name=>readFileSync(new URL(name,root),'utf8')
function sandbox(fail=false) {
  const scope='https://academy.example/club/'
  const handlers={},deleted=[],saved=new Set()
  let claimed=false
  const self={registration:{scope},clients:{claim(){claimed=true}},
    addEventListener(name,fn){handlers[name]=fn}}
  const prefix='chess-academy-web:'+scope+':'
  const caches={
    async keys(){return [prefix+'previous',prefix+self.edition,'another-site','chess-academy-web:https://academy.example/:keep']},
    async delete(key){deleted.push(key)},
    async open(key){
      assert.equal(key,prefix+self.edition)
      return {
        async addAll(requests) {
          if(fail) throw Error('network')
          for(const req of requests){
            assert(req.url.startsWith(scope))
            assert.equal(req.cache,'reload')
            saved.add(req.url)
          }
        },
        async match(key){return saved.has(key)?key:undefined}
      }
    }
  }
  const context={URL,Request,self,caches,importScripts(file){runInNewContext(read(file),{self})}}
  runInNewContext(read('sw.js'),context)
  function dispatch(type,request) {
    let promise
    handlers[type]({request,waitUntil(p){promise=p},respondWith(p){promise=p}})
    return promise
  }
  return {dispatch,scope,saved,deleted,get claimed(){return claimed},prefix}
}
test('El modo sin conexión incluye todas las actividades, 3D y WASM, aislado por ruta',async()=>{
  const {scope,dispatch,saved,deleted,prefix}=sandbox()
  await dispatch('install')
  const files=readdirSync(root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile())
  assert.equal(saved.size,files.length-2)
  await dispatch('activate')
  assert.deepEqual(deleted,[prefix+'previous'])
  const get=(url,mode='cors',method='GET')=>dispatch('fetch',{url,method,mode})
  assert.equal(await get(scope+'?inicio','navigate'),scope+'index.html')
  for(const name of ['vendor/stockfish.wasm','puzzles.json','board3d.js','manifest.webmanifest','tutor.js']) {
    assert.equal(await get(scope+name),scope+name)
  }
  assert.equal(get(scope+'index.html','cors','POST'),undefined)
  assert.equal(get(scope+'ajeno.js'),undefined)
  assert.equal(get('https://other.example/club/index.html'),undefined)
  for(const icon of JSON.parse(read('manifest.webmanifest')).icons){
    const data=readFileSync(new URL(icon.src,root))
    assert.equal(data.readUInt32BE(0),0x89504e47)
    assert.equal(data.readUInt32BE(16)+'x'+data.readUInt32BE(20),icon.sizes)
  }
})
test('Si la descarga falla se conserva la versión anterior',async()=>{
  const worker=sandbox(true)
  await assert.rejects(worker.dispatch('install'),/network/)
  assert.deepEqual(worker.deleted,[])
  assert(!worker.claimed)
})
