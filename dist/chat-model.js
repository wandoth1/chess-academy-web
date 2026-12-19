// This module never downloads models or keeps any conversation history.
const local='http://127.0.0.1:11434/api/'
const allowed=['gemma3:1b','gemma3:4b']
class Notice extends Error {}
const cancelled=()=>new DOMException('Consulta cancelada.','AbortError')
function check(signal) {
  if(signal?.aborted) throw cancelled()
}

// No queued turns. Keep the slot until the underlying request settles, even
// if the caller has already cancelled. Web Locks also covers other tabs.
let busy=false
function occupied() {
  throw new Notice('Ollama ya tiene una consulta en curso. Espera a que termine.')
}
async function exclusive(work,signal) {
  try {
    const locks=globalThis.navigator?.locks
    if(!locks) return await work(signal)
    return await locks.request('chess-academy-ollama',{ifAvailable:true},lock=>{
      check(signal)
      return lock ? work(signal) : occupied()
    })
  } finally {
    busy=false
  }
}

async function run(provider,external,ms,work) {
  check(external)
  if(provider!=='ollama') throw new Notice('Solo se admite Gemma local con Ollama.')
  if(busy) occupied()
  const control=new AbortController()
  let stop
  const stopped=new Promise((_,reject)=>{
    stop=()=>{control.abort();reject(cancelled())}
  })
  external?.addEventListener('abort',stop,{once:true})
  const timer=setTimeout(stop,ms)
  busy=true
  try {
    const result=await Promise.race([exclusive(work,control.signal),stopped])
    check(control.signal)
    return result
  } catch(error) {
    check(external)
    if(control.signal.aborted) throw new Notice('La IA local ha tardado demasiado. Vuelve a intentarlo.')
    if(error instanceof Notice) throw error
    // Never echo server bodies, local paths or prompts.
    throw new Notice('No se pudo consultar Ollama. Comprueba que está abierto y que este sitio tiene permiso para acceder a él.')
  } finally {
    clearTimeout(timer)
    external?.removeEventListener('abort',stop)
  }
}

async function request(path,signal,body) {
  check(signal)
  const url=local+path
  const response=await fetch(url,{
    method:body?'POST':'GET',credentials:'omit',redirect:'error',cache:'no-store',
    referrerPolicy:'no-referrer',mode:'cors',signal,
    ...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})
  })
  check(signal)
  if(!response.ok || response.redirected || (response.url && response.url!==url)) throw Error()
  const data=await response.json()
  check(signal)
  if(!data || data.error) throw Error()
  return data
}

// A local tag can be reassigned to a larger model or a cloud reference.
// Require consistent size information in both tags and show before chat.
function suitable(info,name) {
  const {details,model_info:metadata}=info
  if(!details || typeof details.parameter_size!=='string') return false
  if((info.name!=null && info.name!==name) || (info.model!=null && info.model!==name)) return false
  if(details.families!=null && !Array.isArray(details.families)) return false
  const families=[details.family,metadata?.['general.architecture'],...(details.families??[])]
  if(!families.includes('gemma3') || families.some(value=>value!=null && value!=='gemma3')) return false
  const bytes=name==='gemma3:1b'?2e9:4e9
  if(info.size!=null && (!Number.isSafeInteger(info.size) || info.size<=0 || info.size>bytes)) return false
  if([info,details].some(meta=>Object.keys(meta).some(k=>/^(?:remote|cloud|host)/i.test(k) && meta[k]))) return false
  const size=/^([0-9]+(?:\.[0-9]+)?)\s*([BM])$/i.exec(details.parameter_size.trim())
  if(!size) return false
  const parameters=Number(size[1])*(size[2].toUpperCase()==='B'?1e9:1e6)
  const limit=name==='gemma3:1b'?1.5e9:4.5e9
  const count=metadata?.['general.parameter_count']
  return parameters>0 && parameters<=limit &&
    (count==null || (Number.isSafeInteger(count) && count>0 && count<=limit))
}

async function installed(signal) {
  const {models}=await request('tags',signal)
  if(!Array.isArray(models)) throw Error()
  return allowed.filter(name=>{
    const hits=models.filter(entry=>entry?.name===name || entry?.model===name)
    return hits.length===1 && suitable(hits[0],name)
  })
}

async function checkModel(model,signal) {
  // Tags alone do not tell us whether this is an embedding model, or a
  // locally named reference to a remote model. Inspect before sending text.
  const info=await request('show',signal,{model})
  return suitable(info,model) && Array.isArray(info.capabilities) && info.capabilities.includes('completion')
}

async function listModels(signal) {
  const models=[]
  for(const name of await installed(signal)) {
    if(await checkModel(name,signal)) models.push(name)
  }
  if(!models.length) throw new Notice('No encuentro una copia local compatible de gemma3:1b o gemma3:4b en Ollama.')
  return {model:models[0],models}
}

async function ollamaReply({model,system,prompt,format},signal) {
  // Recheck the selected model even when the UI remembers an older list.
  if(!allowed.includes(model) || !(await installed(signal)).includes(model) || !await checkModel(model,signal)) {
    throw new Notice('Ese modelo local no está disponible. Vuelve a conectar Ollama.')
  }
  const data=await request('chat',signal,{
    model,stream:false,keep_alive:0,format,
    messages:[{role:'system',content:system},{role:'user',content:prompt}],
    options:{temperature:0.2,num_gpu:0,num_thread:3,num_ctx:2048,num_predict:200}
  })
  if(data.done===false || data.done_reason==='length' || (data.model && data.model!==model) ||
    (data.message?.role && data.message.role!=='assistant')) {
    throw new Notice('Ollama no terminó la respuesta. Prueba con una pregunta más corta.')
  }
  return data.message?.content
}

export async function connectModel(provider,signal) {
  return run(provider,signal,15000,listModels)
}

export async function generateReply({provider,model,system,prompt,format,signal}) {
  return run(provider,signal,90000,async stop=>{
    if(typeof system!=='string' || typeof prompt!=='string' || !prompt.trim()) {
      throw new Notice('Escribe una pregunta para la IA local.')
    }
    const raw=await ollamaReply({model,system,prompt,format},stop)
    if(typeof raw!=='string' || !raw.trim() || /<\/?think>/i.test(raw)) {
      throw new Notice('La IA local no devolvió una respuesta de texto válida.')
    }
    return raw.trim()
  })
}
