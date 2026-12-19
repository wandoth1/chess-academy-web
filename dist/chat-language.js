// Optional language understanding. Only use a built-in model that is already
// installed. The model picks a topic, never a move, answer, hint or action.
const topics=[
  'Explica mi jugada','¿Qué hizo mi rival?','¿Qué piezas tengo en peligro?',
  '¿Quién tiene más material?', '¿Qué puedo capturar?', '¿Puedo enrocar?',
  '¿Estoy en jaque?', '¿Cómo evito el mate del pastor?', '¿Cuál es el objetivo?',
  '¿Cuánto vale cada pieza?', '¿Qué es una clavada?', '¿Qué es un ataque doble?'
]

export async function clarify(text,signal,model=globalThis.LanguageModel) {
  if(!model?.availability || text.length<6 || /\b[a-h][1-8]/i.test(text)) return null
  const stop=new AbortController()
  let release
  const stopped=new Promise(resolve=>{release=resolve})
  const cancel=()=>{stop.abort();release(null)}
  const timer=setTimeout(cancel,3500)
  signal.addEventListener('abort',cancel,{once:true})
  const spanish=[{type:'text',languages:['es']}]
  const settings={expectedInputs:spanish,expectedOutputs:spanish}
  let session
  try {
    if(signal.aborted || await Promise.race([model.availability(settings),stopped])!=='available' || stop.signal.aborted) return null
    const create=Promise.resolve(model.create({...settings,signal:stop.signal})).then(value=>{
      if(stop.signal.aborted) {value?.destroy?.();return null}
      return value
    })
    session=await Promise.race([create,stopped])
    if(!session) return null
    const prompt='Elige la pregunta de ajedrez que significa lo mismo que el mensaje. '+
      'Si ninguna coincide con claridad elige 0. Responde solo con el número.\n'+
      topics.map((q,i)=>(i+1)+'. '+q).join('\n')+'\nMensaje del alumno: '+JSON.stringify(text)
    const result=await Promise.race([session.prompt(prompt,{signal:stop.signal}),stopped])
    if(stop.signal.aborted || !/^\d{1,2}$/.test(result.trim())) return null
    return topics[Number(result)-1]??null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort',cancel)
    session?.destroy?.()
  }
}
