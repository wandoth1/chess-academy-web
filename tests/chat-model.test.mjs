import {test} from 'node:test'
import assert from 'node:assert/strict'
import {getEventListeners} from 'node:events'
import {connectModel,generateReply} from '../dist/chat-model.js'

const local='http://127.0.0.1:11434/api/'
const model='gemma3:4b'
const system='Responde como profesor en español.'
const prompt='Pregunta del alumno sobre el caballo.'
const question={provider:'ollama',model,system,prompt}
const tiny='gemma3:1b'
const details={family:'gemma3',parameter_size:'4.3B'}
const small={family:'gemma3',parameter_size:'1.0B'}
const tags={models:[{name:model,model,details,size:3000000000}]}
const text={details,capabilities:['completion','vision']}
const answer={done:true,model,message:{role:'assistant',content:'  Hola.  '}}

function fakeServer(t,respond) {
  const calls=[]
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    const body=options.body && JSON.parse(options.body)
    calls.push({url,options,body})
    const data=await respond(url.slice(local.length),body,options)
    return {ok:true,url,json:async()=>data}
  })
  return calls
}

test('Solo ofrece los dos nombres exactos y elige Gemma de 1B antes que 4B',async t=>{
  const names=['qwen3.5:9b','gemma3:12b','gemma3:latest','gemma3','gemma3:1b-cloud','Gemma3:4b',
    'gemma3:4b-cloud','gemma3:1b-q4','../gemma3:1b','https://otro','<b>hola</b>:12b','gemma3:1b/../../pull',
    'gemma3:4b\u202e','gemma3:1b?remote','gemma3:1b#fragmento','gemma3:4b ',null,model,tiny]
  const models=names.map(name=>({name,details:name===tiny?small:details}))
  const calls=fakeServer(t,(path,body)=>{
    if(path==='tags') return {models}
    return body.model===tiny?{...text,details:small}:text
  })
  assert.deepEqual(await connectModel('ollama'),{model:tiny,models:[tiny,model]})
  assert.equal(calls[0].url,local+'tags')
  assert.equal(calls[0].options.method,'GET')
  assert.deepEqual(calls.slice(1).map(c=>c.body.model),[tiny,model])
  assert.ok(calls.slice(1).every(c=>c.url===local+'show'))
})

test('Un ajuste manipulado o un proveedor distinto no puede activar un modelo del navegador ni otro modelo local',async t=>{
  const calls=fakeServer(t,()=>{throw Error()})
  for(const provider of ['browser','https://otro',null]) {
    await assert.rejects(connectModel(provider),/Solo se admite/)
    await assert.rejects(generateReply({...question,provider}),/Solo se admite/)
  }
  for(const name of ['qwen3.5:9b','gemma3:12b','gemma3:latest','gemma3:1b-cloud','gemma3:4b ',
    'gemma3:4b/../../pull','../foo:4b',null]) {
    await assert.rejects(generateReply({...question,model:name}),/no está disponible/)
  }
  assert.equal(calls.length,0)
})

test('Solo chat recibe el mensaje, con un modelo aún instalado, sin credenciales, caché ni redirecciones',async t=>{
  const calls=fakeServer(t,path=>({tags,show:text,chat:answer})[path])
  const control=new AbortController()
  assert.equal(await generateReply({...question,signal:control.signal}),'Hola.')
  assert.deepEqual(calls.map(c=>c.url),['tags','show','chat'].map(path=>local+path))
  for(const {options} of calls) {
    assert.equal(options.credentials,'omit')
    assert.equal(options.redirect,'error')
    assert.equal(options.cache,'no-store')
    assert.equal(options.referrerPolicy,'no-referrer')
    assert.ok(options.signal instanceof AbortSignal)
  }
  assert.equal(calls[0].body,undefined)
  assert.deepEqual(calls[1].body,{model})
  const {options,body}=calls[2]
  assert.equal(options.method,'POST')
  assert.deepEqual(options.headers,{'Content-Type':'application/json'})
  assert.deepEqual(body.messages,[{role:'system',content:system},{role:'user',content:prompt}])
  assert.equal(body.model,model)
  assert.equal(body.stream,false)
  assert.equal(body.keep_alive,0)
  assert.deepEqual(body.options,{temperature:0.2,num_gpu:0,num_thread:3,num_ctx:2048,num_predict:200})
  assert.equal(getEventListeners(control.signal,'abort').length,0)
})

test('No se envía texto si el modelo desaparece, cambia de tamaño, es remoto o carece de datos',async t=>{
  let list=tags,descriptor=text
  const calls=fakeServer(t,path=>path==='tags'?list:descriptor)
  assert.deepEqual(await connectModel('ollama'),{model,models:[model]})
  const unsafe=[
    {remote_host:'https://otro'},{remote_model:'otro'},{model:'foo:cloud'},
    {details:{...details,remote:true}},{details:{...details,family:'qwen3'}},
    {details:{parameter_size:'1.0B'}},{details:{parameter_size:'1.0B',families:['qwen']}},
    {details:{...details,families:['qwen']}},{size:25000000000},
    {details:{parameter_size:'12.0B'}},{details:{parameter_size:'4.501B'}},
    {details:{parameter_size:'4B y 22B'}},{details:{parameter_size:'0B'}},
    {details:{parameter_size:'1T'}},{details:{}},{details:null},{size:0},
    {model_info:{'general.parameter_count':4500000001}},{model_info:{'general.architecture':'qwen3'}}
  ]
  for(const extra of unsafe) {
    descriptor=text
    list={models:[{...tags.models[0],...extra}]}
    await assert.rejects(generateReply(question),/no está disponible/)
    assert.equal(calls.at(-1).url,local+'tags')
    list=tags
    descriptor={...text,...extra}
    await assert.rejects(generateReply(question),/no está disponible/)
  }
  for(descriptor of [{...text,capabilities:['embedding']},{details},{}]) {
    await assert.rejects(connectModel('ollama'),/copia local/)
    await assert.rejects(generateReply(question),/no está disponible/)
  }
  descriptor=text
  for(list of [{models:[]},{models:[...tags.models,...tags.models]},{models:[{name:tiny,details}]}]) {
    await assert.rejects(connectModel('ollama'),/copia local/)
    await assert.rejects(generateReply(question),/no está disponible/)
  }
  assert.ok(calls.every(c=>[local+'tags',local+'show'].includes(c.url)))
  assert.ok(calls.every(c=>!c.body || Object.keys(c.body).join()==='model'))
})

test('Errores de transporte, redirecciones y texto incompleto no exponen respuestas internas',async t=>{
  let reply
  const calls=fakeServer(t,path=>({tags,show:text,chat:reply})[path])
  for(reply of [{error:'detalle privado'},null,{message:{content:'  '}},
    {message:{content:'<think>detalle privado</think>'}},{...answer,done:false},
    {...answer,done_reason:'length'},{...answer,model:'otro:1b'}]) {
    await assert.rejects(generateReply(question),e=>/Ollama|IA local/.test(e.message)&&!e.message.includes('privado'))
  }
  assert.ok(calls.length>0)
  let read=false
  globalThis.fetch.mock.mockImplementation(async()=>({ok:true,redirected:true,json(){ read=true }}))
  await assert.rejects(connectModel('ollama'),/Ollama/)
  assert.equal(read,false)
  globalThis.fetch.mock.mockImplementation(async()=>{throw Error('detalle privado')})
  await assert.rejects(generateReply(question),e=>/Ollama/.test(e.message)&&!e.message.includes('privado'))
})

test('Cancelar antes, durante o después de una consulta de metadatos nunca envía el mensaje',async t=>{
  const pending=Promise.withResolvers()
  const started=Promise.withResolvers()
  const calls=fakeServer(t,path=>{
    if(path==='tags') return tags
    started.resolve()
    return pending.promise
  })
  await assert.rejects(connectModel('ollama',AbortSignal.abort('detalle privado')),{name:'AbortError'})
  assert.equal(calls.length,0)
  const control=new AbortController()
  const task=generateReply({...question,signal:control.signal})
  await started.promise
  control.abort('detalle privado')
  await assert.rejects(task,{name:'AbortError'})
  assert.ok(calls[1].options.signal.aborted)
  assert.equal(getEventListeners(control.signal,'abort').length,0)
  pending.resolve(text)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(calls.length,2)
})

test('Una consulta a la vez, también si se cancela antes de que el servidor responda',async t=>{
  const waiting=Promise.withResolvers(),started=Promise.withResolvers()
  const calls=fakeServer(t,path=>{
    if(path==='chat') {started.resolve();return waiting.promise}
    return path==='tags'?tags:text
  })
  const control=new AbortController()
  const first=generateReply({...question,signal:control.signal})
  await started.promise
  await assert.rejects(generateReply(question),/consulta en curso/)
  await assert.rejects(connectModel('ollama'),/consulta en curso/)
  control.abort()
  await assert.rejects(first,{name:'AbortError'})
  assert.ok(calls[2].options.signal.aborted)
  await assert.rejects(generateReply(question),/consulta en curso/)
  assert.equal(calls.length,3)
  waiting.resolve(answer)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(await generateReply(question),'Hola.')
  assert.equal(calls.length,6)
})

test('Con Web Locks una pestaña ocupada impide consultas paralelas en otra',async t=>{
  const previous=Object.getOwnPropertyDescriptor(navigator,'locks')
  let request
  Object.defineProperty(navigator,'locks',{configurable:true,value:{request(name,opts,fn){
    request={name,opts}
    return fn(null)
  }}})
  t.after(()=>{
    if(previous) Object.defineProperty(navigator,'locks',previous)
    else delete navigator.locks
  })
  const calls=fakeServer(t,()=>{throw Error()})
  await assert.rejects(generateReply(question),/consulta en curso/)
  assert.deepEqual(request,{name:'chess-academy-ollama',opts:{ifAvailable:true}})
  assert.equal(calls.length,0)
})

test('El plazo máximo cancela una petición bloqueada incluso si el transporte no responde',async t=>{
  const pendingTags=Promise.withResolvers()
  const calls=fakeServer(t,()=>pendingTags.promise)
  let timeout,cleared=false
  t.mock.method(globalThis,'setTimeout',fn=>{timeout=fn;return 42})
  t.mock.method(globalThis,'clearTimeout',id=>{cleared=id===42})
  const control=new AbortController()
  const pending=generateReply({...question,signal:control.signal})
  timeout()
  await assert.rejects(pending,/tardado demasiado/)
  pendingTags.resolve(tags)
  assert.equal(cleared,true)
  assert.ok(calls[0].options.signal.aborted)
  assert.equal(getEventListeners(control.signal,'abort').length,0)
})
