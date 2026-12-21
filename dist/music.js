import {tr} from './language.js'
import {audioContext,suspendAudio} from './sound.js'
import {createPlayer} from './music-audio.js'

const key='chess-academy-web.music'
const title=tr('Música y ambiente','Music and ambience')
const tracks={
  castle:[tr('Castillo medieval','Medieval castle'),tr('Laúd, arpa y flauta','Lute, harp and flute'),
    'M3 21h18M4 20V9L2 7V3h3v2h3V3h2v4L8 9v3h8V9l-2-2V3h2v2h3V3h3v4l-2 2v11M10 21v-3a2 2 0 0 1 4 0v3'],
  monastery:[tr('Monasterio','Monastery'),tr('Piano ambiental','Ambient piano'),
    'M4 21V10Q4 5 12 2q8 3 8 8v11ZM8 21v-7q0-2 2-3 2 1 2 3v7m0-7q0-2 2-3 2 1 2 3v7M14 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z'],
  focus:[tr('Concentración','Focus'),tr('Pulsos suaves y notas de cristal','Soft pulses and glass tones'),
    'M2 14q4-6 10-1t10-1M2 18q4-5 10-1t10-1M7 9a5 5 0 0 1 10 0'],
  king:[tr('Sala del rey','King’s hall'),tr('Fuego, lluvia y viento, sin melodía','Fire, rain and wind, no melody'),
    'M14 2c2 5-2 6 3 10q2-1 2-4c5 7 0 14-7 14s-12-8-6-15q0 4 3 5C8 8 11 4 14 2ZM9 21q-1-3 3-7 5 5 3 7']
}
const svg=path=>`<svg aria-hidden="true" focusable="false" class="icon" viewBox="0 0 24 24"><path d="${path}"/></svg>`

export function musicPreferences(raw) {
  const track=typeof raw?.track==='string'&&Object.hasOwn(tracks,raw.track)?raw.track:'castle'
  const volume=Number.isInteger(raw?.volume)&&raw.volume>=0&&raw.volume<=100?raw.volume:42
  return {track,volume}
}

function markup({track,volume}) {
  const options=Object.entries(tracks).map(([id,[name,detail,path]])=>`<label>
    <input type="radio" name="music-track" value="${id}" ${id===track?'checked':''}>
    <span class="music-choice">
      <span class="music-art music-${id}">${svg(path)}</span>
      <span><b>${name}</b><small>${detail}</small></span>
      <span class="music-mark" aria-hidden="true">${svg('m5 12 4 4L19 6')}</span>
    </span>
  </label>`).join('')
  return `<div class="music-controls">
    <fieldset class="music-options"><legend class="sr">${tr('Elige un ambiente','Choose an atmosphere')}</legend>${options}</fieldset>
    <div class="music-gain">
      <label for="music-volume">${tr('Volumen de la música','Music volume')}</label>
      <output for="music-volume" aria-live="off">${volume}%</output>
      <input id="music-volume" type="range" min="0" max="100" step="1" value="${volume}" aria-valuetext="${volume}%">
    </div>
    <div class="music-transport">
      <button type="button" class="primary" data-music-toggle></button>
      <button type="button" class="secondary" data-ui="close">${tr('Listo','Done')}</button>
    </div>
    <p class="music-alert" role="status" hidden></p>
  </div>`
}

// One controller per page, independent of chess positions, rooms, and
// profile backups. The user's previous play state never implies autoplay.
export function musicController({modal,showDialog,effects}) {
  let saved
  try {saved=JSON.parse(localStorage.getItem(key))} catch {}
  const prefs=musicPreferences(saved)
  let playing=false, hidden=document.hidden, generation=0, ctx, player, restoreEffects, error=''
  const save=()=>{
    try {localStorage.setItem(key,JSON.stringify(prefs))} catch {}
  }
  function display() {
    const label=playing?title+' · '+tracks[prefs.track][0]:title
    for(const button of document.querySelectorAll('[data-ui="music"]')) {
      button.title=label
      button.setAttribute('aria-label',label)
      button.classList.toggle('music-active',playing&&prefs.volume>0&&!error)
    }
    if(!modal.open||modal.dataset.dialog!=='music') return
    const action=modal.querySelector('[data-music-toggle]')
    const name=playing?tr('Pausar','Pause'):tr('Reproducir','Play')
    if(action.dataset.label!==name) {
      action.innerHTML=svg(playing?'M7 4h3v16H7zM14 4h3v16h-3z':'M7 4v16l13-8Z')+name
      action.dataset.label=name
    }
    const note=modal.querySelector('.music-alert')
    const message=error||(prefs.volume===0?tr('Sube el volumen para escuchar.','Raise the volume to listen.'):'')
    if(message!==note.textContent) note.textContent=message
    note.hidden=!message
  }
  const idle=()=>{if(!effects())suspendAudio()}
  function failed() {
    playing=false
    player?.stop(true)
    idle()
    error=tr('No se pudo iniciar el audio. Comprueba el permiso de sonido del navegador e inténtalo de nuevo.',
      'Audio could not start. Check the browser’s sound permission and try again.')
    display()
  }
  async function start() {
    const n=++generation
    error=''
    display()
    if(hidden||!prefs.volume||!playing)return
    try {
      const current=audioContext()
      if(ctx!==current) {
        player?.stop(true)
        ctx=current
        player=createPlayer(ctx,{onIdle:idle,onError:failed})
      }
      await ctx.resume()
      if(generation!==n) {
        if(hidden||((!playing||!prefs.volume)&&!effects()))suspendAudio()
        return
      }
      if(ctx.state!=='running')throw Error('Audio unavailable')
      player.play(prefs.track,prefs.volume)
    } catch {if(generation===n)failed()}
  }
  function pause() {
    generation++
    playing=false
    player?.stop()
    display()
  }
  function visibility(next) {
    if(hidden===next)return
    hidden=next
    if(hidden) {
      generation++
      player?.stop(true)
      const unlocked=suspendAudio()
      restoreEffects=effects()?unlocked:null
    } else {
      if(playing&&prefs.volume) start()
      else if(restoreEffects&&effects()) restoreEffects.resume().catch(()=>{})
      restoreEffects=null
    }
  }
  document.addEventListener('visibilitychange',()=>visibility(document.hidden))
  window.addEventListener('pagehide',()=>visibility(true))
  window.addEventListener('pageshow',()=>visibility(document.hidden))

  function open() {
    showDialog('music',title,markup(prefs))
    const panel=modal.querySelector('.music-controls')
    const volume=panel.querySelector('#music-volume')
    const toggle=panel.querySelector('[data-music-toggle]')
    toggle.onclick=()=>{
      if(playing)return pause()
      playing=true
      start()
    }
    volume.oninput=()=>{
      const before=prefs.volume
      prefs.volume=Number(volume.value)
      const text=prefs.volume+'%'
      panel.querySelector('output').textContent=text
      volume.setAttribute('aria-valuetext',text)
      if(!prefs.volume&&before) {
        generation++
        player?.stop()
      } else if(!before&&playing)start()
      else player?.volume(prefs.volume)
      display()
    }
    volume.onchange=save
    panel.querySelector('.music-options').onchange=e=>{
      if(!Object.hasOwn(tracks,e.target.value))return
      prefs.track=e.target.value
      save()
      if(playing)start()
      else display()
    }
    display()
  }
  return {open}
}
