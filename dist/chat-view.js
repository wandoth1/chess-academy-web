// Only UI state lives here. The academy owns the conversation and analyses.
const byId=id=>document.getElementById(id)
const element=(name,text,style)=>{
  const node=document.createElement(name)
  if(text) node.textContent=text
  if(style) node.className=style
  return node
}

function context(s) {
  if(s.mode==='progress') return ['progress','Mi progreso']
  if(s.mode==='play') return ['play',s.play.status]
  if(s.mode==='learn') return s.lesson.complete?['check','Lección completada']:['target',s.lesson.prompt]
  const p=s.puzzle
  if(p.complete) return ['check','Ejercicio resuelto']
  if(p.unverified) return ['info',p.checking?'Comprobando la posición…':'Sin recomendación verificada.']
  if(p.assessing) return ['clock','Comprobando tu alternativa…']
  const goal=p.mateGoal||p.theme==='Mate en 2'&&p.step===1?'Mate en una':p.personal?'Encuentra la mejora':p.theme
  return ['target',goal+' · Juegan '+(s.board.turn==='w'?'blancas':'negras')]
}

function message({role,text,label}) {
  const user=role==='user'
  const item=element('div',null,user?'chat-user':'chat-coach')
  const who=user?'Tú':'Entrenador'
  item.append(element('small',label?who+' · '+label:who,label?'':'sr'),element('p',text))
  return item
}

// Keep controls mounted while the controller looks for installed local models.
function providerControls(icon) {
  const toggle=byId('chat-ai'), mode=byId('chat-mode'), action=byId('chat-ai-action')
  const providers=byId('chat-providers'), models=byId('chat-model')
  const [gemma,basic]=providers.children
  const status=byId('chat-ai-state'), guided=byId('chat-guided')
  const names={'gemma3:1b':'Gemma 3 · 1B','gemma3:4b':'Gemma 3 · 4B'}
  let choices=''
  toggle.insertAdjacentHTML('beforeend',icon('chevron'))
  byId('chat-return').insertAdjacentHTML('afterbegin',icon('chat'))
  return s=>{
    const ai=s.chat.ai
    const play=s.mode==='play'
    const enabled=ai.provider==='ollama'
    const active=enabled&&play&&ai.eligible
    const selected=names[ai.model]??'Gemma 3'
    mode.textContent=ai.checking?'Buscando Gemma…':active?selected:play?'Básico':'Guiado'
    action.hidden=ai.checking||active
    action.textContent=enabled?'Gemma en Jugar':'Activar Gemma'
    toggle.title=mode.textContent+' · Opciones de IA'
    toggle.classList.toggle('ai-enabled',active)
    guided.hidden=play
    providers.setAttribute('aria-busy',String(ai.checking))
    gemma.hidden=active
    gemma.textContent=ai.checking?'Buscando Gemma…':play?'Activar Gemma':
      enabled?'Ir a Jugar con Gemma':'Ir a Jugar y activar Gemma'
    gemma.setAttribute('aria-disabled',String(ai.checking||s.chat.busy))
    basic.hidden=!enabled&&!ai.checking
    basic.setAttribute('aria-disabled',String(s.chat.busy))
    const values=JSON.stringify(ai.models)
    if(values!==choices) {
      choices=values
      models.replaceChildren(...ai.models.map(name=>{
        const opt=element('option',name)
        opt.value=name
        return opt
      }))
    }
    byId('chat-model-row').hidden=!enabled||ai.models.length<2
    models.disabled=ai.checking||s.chat.busy
    if(models.value!==ai.model) models.value=ai.model
    const note=ai.notice||(ai.checking?'Consultando Ollama…':enabled?selected+' en Jugar.':'Modo básico con Stockfish.')
    if(status.textContent!==note) status.textContent=note
    return active
  }
}

export function createChat({send,icon,coachOptions}) {
  const trigger=document.querySelector('[data-ui="coach"]')
  const root=byId('chat'), panel=byId('panel')
  const field=byId('chat-input'), submit=byId('chat-send')
  const scroll=byId('chat-scroll'), log=byId('chat-log')
  const chips=byId('chat-suggestions'), busy=byId('chat-busy')
  const menu=byId('chat-menu'), options=byId('chat-options')
  const guide=byId('chat-context')
  const touch=matchMedia('(pointer:coarse)')
  const showProvider=providerControls(icon)
  let state,activity,previous=[],suggested='',waiting=false,answeredNotice,requestedProvider
  const drafts=new Map()
  byId('chat-close').innerHTML=icon('close')
  menu.innerHTML=icon('more')
  submit.innerHTML=icon('send')

  function composer() {
    submit.disabled=!waiting && (!field.value.trim()||state.stats.restoring)
    if(field.hidden || root.hidden || !options.hidden) return
    field.style.overflowY='hidden'
    field.style.height='auto'
    field.style.height=(field.scrollHeight+1)+'px'
    if(field.scrollHeight>field.clientHeight+1) field.style.overflowY='auto'
  }
  function lastMessage() {
    const last=log.lastElementChild
    if(!last||waiting) { scroll.scrollTop=scroll.scrollHeight; return }
    // Keep the beginning of a long explanation visible on a short screen.
    const offset=last.getBoundingClientRect().top-scroll.getBoundingClientRect().top
    scroll.scrollTop=Math.min(scroll.scrollHeight-scroll.clientHeight,scroll.scrollTop+offset)
  }
  function fitContext() {
    // Keep the new task visible. The full explanation is also in the activity panel.
    const note=guide.querySelector('small')
    if(note && state.notice?.type==='success') {
      note.hidden=false
      note.hidden=guide.scrollHeight>guide.clientHeight
    }
    guide.tabIndex=guide.scrollHeight>guide.clientHeight?0:-1
  }
  function conversation(chat,reset) {
    const {messages,suggestions}=chat
    const model=chat.ai.provider==='ollama' && chat.ai.eligible
    busy.lastChild.textContent=model?'Gemma está pensando en la CPU…':'Preparando la respuesta…'
    // Keep existing live-region nodes, even as the controller retires old
    // exchanges. Screen readers should hear only the new turns.
    const ids=messages.map(({role,label,text})=>JSON.stringify([role,label,text]))
    if(!reset && previous.length>ids.length && ids.length>1 && previous[0]===ids[0]) {
      const start=previous.indexOf(ids[1],1)
      if(start>1) {
        previous.splice(1,start-1)
        for(let i=1;i<start;i++) log.children[1].remove()
      }
    }
    let keep=0
    while(!reset && keep<ids.length && previous[keep]===ids[keep]) keep++
    const changed=keep!==ids.length||keep!==previous.length
    const follow=scroll.scrollHeight-scroll.clientHeight-scroll.scrollTop<30
    const wasWaiting=waiting
    while(log.childElementCount>keep) log.lastElementChild.remove()
    for(let i=keep;i<messages.length;i++) log.append(message(messages[i]))
    previous=ids
    root.classList.toggle('chat-welcome',ids.length===1 && messages[0].role==='coach')
    if(waiting!==chat.busy) {
      waiting=chat.busy
      busy.hidden=!waiting
      submit.innerHTML=icon(waiting?'stop':'send')
      submit.title=waiting?'Cancelar respuesta':'Enviar mensaje'
      submit.setAttribute('aria-label',submit.title)
      submit.classList.toggle('stopping',waiting)
    }
    const key=JSON.stringify(suggestions)
    if(key!==suggested) {
      suggested=key
      chips.replaceChildren(...suggestions.map(text=>{
        const chip=element('button',text)
        chip.type='button'
        return chip
      }))
      chips.scrollLeft=0
    }
    chips.hidden=!suggestions.length||waiting
    if(reset||wasWaiting!==waiting||changed) {
      composer()
      if(reset||follow||waiting||messages.at(-1)?.role==='user') lastMessage()
    }
  }
  function update(s,opening=false) {
    state=s
    if(root.hidden) return
    const stats=s.mode==='progress'
    if(stats && root.parentNode!==byId('main')) byId('progress').before(root)
    if(!stats && root.parentNode!==byId('work')) panel.after(root)
    const key=stats?'progress':s.mode+'-'+s.board.positionId
    if(activity!==key) {
      if(field.value) drafts.set(activity,field.value)
      if(drafts.size>8) drafts.delete(drafts.keys().next().value)
      field.value=drafts.get(key)??''
      drafts.delete(key)
      if(!options.hidden) setOptions(false)
    }
    const active=showProvider(s)
    const [glyph,goal]=context(s)
    const text=active?goal+' · La IA puede equivocarse.':goal
    if(guide.dataset.icon!==glyph) {
      guide.dataset.icon=glyph
      guide.innerHTML=icon(glyph)+'<span></span>'
    }
    const note=answeredNotice===s.notice?null:s.notice?.text
    const summary=note?text+' '+note:text
    if(guide.textContent!==summary) {
      const line=guide.lastElementChild
      line.textContent=text
      if(note) line.append(element('small',' '+note))
      guide.scrollTop=0
      fitContext()
    }
    conversation(s.chat,activity!==key)
    if(opening) { composer(); lastMessage() }
    activity=key
    if(!options.hidden) coachOptions()
    if(requestedProvider && !s.chat.ai.checking) {
      const success=s.chat.ai.provider===requestedProvider
      requestedProvider=null
      if(!options.hidden) {
        if(success) {
          setOptions(false)
          composer()
          fitContext()
          field.focus({preventScroll:true})
        } else byId('chat-ai-state').scrollIntoView({block:'nearest'})
      }
    }
  }
  function focusChat() {
    // Do not open the virtual keyboard over the position until the student taps the field.
    const target=touch.matches?scroll:field
    target.focus({preventScroll:true})
  }
  function setOptions(show) {
    byId('chat-thread').hidden=show
    options.hidden=!show
    menu.setAttribute('aria-expanded',String(show))
    byId('chat-ai').setAttribute('aria-expanded',String(show))
    menu.innerHTML=icon(show?'chat':'more')
    menu.title=show?'Cerrar opciones del entrenador':'Opciones del entrenador'
    menu.setAttribute('aria-label',menu.title)
    if(show) {
      coachOptions()
      options.scrollTop=0
      byId('chat-return').focus({preventScroll:true})
    }
  }
  function toggle() {
    const open=root.hidden
    root.hidden=!open
    panel.hidden=open
    trigger.setAttribute('aria-expanded',String(open))
    document.body.classList.toggle('chat-open',open)
    if(open) {
      update(state,true)
      focusChat()
      root.scrollIntoView({block:'nearest',inline:'nearest'})
    } else {
      setOptions(false)
      trigger.focus()
      if(waiting) send('cancelChat')
    }
  }
  function escape() {
    if(root.hidden) return
    if(options.hidden) toggle()
    else { setOptions(false); focusChat() }
  }
  function ask(text,typed=false) {
    if(!text.trim()||waiting||state.stats.restoring) return
    answeredNotice=state.notice
    if(typed) field.value=''
    if(typed||!touch.matches) field.focus({preventScroll:true})
    else scroll.focus({preventScroll:true})
    composer()
    scroll.scrollTop=scroll.scrollHeight
    send('ask',text.trim())
  }
  byId('chat-close').addEventListener('click',toggle)
  function toggleOptions() {
    setOptions(options.hidden)
    if(options.hidden) focusChat()
  }
  menu.addEventListener('click',toggleOptions)
  byId('chat-ai').addEventListener('click',toggleOptions)
  byId('chat-model').addEventListener('change',event=>{
    if(!event.target.disabled) send('chatModel',event.target.value)
  })
  options.addEventListener('click',event=>{
    const button=event.target.closest('button')
    if(!button||button.disabled||button.getAttribute('aria-disabled')==='true') return
    if(button.dataset.chatAi) {
      if(button.dataset.chatAi==='ollama' && state.mode!=='play') {
        send('mode','play')
        if(state.mode!=='play') return
        setOptions(true)
        root.scrollIntoView({block:'nearest',inline:'nearest'})
        if(state.chat.ai.provider==='ollama') return escape()
      }
      requestedProvider=button.dataset.chatAi
      return send('chatAI',requestedProvider)
    }
    if(button.id==='chat-return') return escape()
    if(button.id==='chat-clear') {
      field.value=''
      setOptions(false)
      composer()
      focusChat()
      send('clearChat')
      return
    }
    // Restore the activity panel for the original study tools and their results.
    if(button.dataset.action==='copy') escape()
    else if(button.dataset.action || button.dataset.ui) toggle()
  })
  chips.addEventListener('click',event=>{
    const chip=event.target.closest('button')
    if(chip) ask(chip.textContent)
  })
  byId('stage').addEventListener('mousedown',event=>{
    // A mouse move on the board should not interrupt a half-written question.
    if(!touch.matches&&document.activeElement===field&&event.target.closest('#board,#scene')) event.preventDefault()
  })
  field.addEventListener('input',composer)
  field.addEventListener('keydown',event=>{
    if(event.key!=='Enter'||event.shiftKey||event.isComposing||event.keyCode===229) return
    event.preventDefault()
    ask(field.value,true)
  })
  submit.addEventListener('click',()=>{
    if(!waiting) return ask(field.value,true)
    focusChat()
    send('cancelChat')
  })
  if(typeof ResizeObserver==='function') {
    let size=''
    new ResizeObserver(()=>{
      const current=root.clientWidth+'x'+root.clientHeight
      if(root.hidden||!options.hidden||!root.clientWidth||current===size) return
      size=current
      composer()
      fitContext()
      const last=log.lastElementChild
      if(last && last.getBoundingClientRect().top<=scroll.getBoundingClientRect().bottom) lastMessage()
    }).observe(root)
  }
  return {update,toggle,escape}
}
