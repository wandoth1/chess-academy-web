import test from 'node:test'
import assert from 'node:assert/strict'
import {measure,score} from '../dist/music-score.js'
import {createPlayer,instrument,weather} from '../dist/music-audio.js'
import {musicController,musicPreferences} from '../dist/music.js'
import {enableAudio,moveSound} from '../dist/sound.js'

test('original scores stay playable across phrase boundaries and long sessions',()=>{
  const parts={castle:['flute','harp','lute'],monastery:['piano'],focus:['glass','pad']}
  for(const [track,voices] of Object.entries(parts)) {
    const heard=new Set()
    for(const start of [0,99990]) for(let bar=start;bar<start+48;bar++) {
      const events=score(track,bar)
      assert.ok(events.length>0&&events.length<=12)
      let last=0
      for(const {pitch,offset,duration,level,voice,pan} of events) {
        assert.ok(Number.isInteger(pitch)&&pitch>=30&&pitch<90)
        assert.ok(offset>=last&&offset<measure(track))
        assert.ok(duration>.2&&duration<7&&level>0&&level<1&&Math.abs(pan)<1)
        heard.add(voice)
        last=offset
      }
    }
    assert.deepEqual([...heard].sort(),voices)
  }
  assert.deepEqual(score('king',0),[])
})

function rms(data) {
  let total=0
  for(const x of data) total+=x*x
  return Math.sqrt(total/data.length)
}
test('instruments have smooth endpoints, are audible and have headroom',()=>{
  for(const voice of ['flute','harp','lute','piano','glass','pad']) {
    const a=instrument(voice,60)
    assert.ok(a.length>=24000)
    assert.ok(a[0]===0&&a.at(-1)===0)
    assert.ok(rms(a)>.02&&a.every(x=>Math.abs(x)<.81))
  }
})

class Param {
  setValueAtTime(v,t){this.value=v;this.time=t}
  setTargetAtTime(v,t,s){this.setValueAtTime(v,t);this.smoothing=s}
  exponentialRampToValueAtTime(v,t){this.setValueAtTime(v,t)}
}
class AudioNode {
  gain=new Param()
  frequency=new Param()
  pan=new Param()
  playbackRate=new Param()
  connect(to){this.to=to;return to}
  disconnect(){this.to=null}
  start(time,offset=0){this.started=time;this.offset=offset}
  stop(time=0){this.stopTime=time}
}
class Context {
  currentTime=0
  sampleRate=48000
  destination={}
  sources=[]
  taps=[]
  outputs=[]
  state='suspended'
  createBuffer(channels,n,hz){
    const data=Array.from({length:channels},()=>new Float32Array(n))
    return {duration:n/hz,getChannelData:i=>data[i]}
  }
  createBufferSource(){const a=new AudioNode();this.sources.push(a);return a}
  createGain(){const g=new AudioNode();this.outputs.push(g);return g}
  createStereoPanner(){return new AudioNode()}
  createConvolver(){return new AudioNode()}
  createOscillator(){const a=new AudioNode();this.taps.push(a);return a}
  async resume(){this.state='running'}
  async suspend(){this.state='suspended'}
  get audible(){return this.sources.filter(s=>s.to)}
  get master(){return this.outputs.filter(g=>g.to===this.destination)}
}
test('the non-musical scene has three different, seamless stereo textures',()=>{
  const ctx=new Context(), durations=new Set()
  for(const sound of ['rain','wind','fire']) {
    const b=weather(ctx,sound)
    durations.add(b.duration)
    const a=b.getChannelData(0)
    assert.notEqual(a[0],b.getChannelData(1)[0])
    assert.ok(Math.abs(a[0]-a.at(-1))<.2)
    assert.ok(rms(a)>.03&&rms(a)<.1)
    assert.ok(a.every(x=>Math.abs(x)<.71))
  }
  assert.equal(durations.size,3)
})

test('weather and reverb are reused while switching, then released when idle or hidden',t=>{
  t.mock.timers.enable({apis:['setInterval','setTimeout']})
  const ctx=new Context(),player=createPlayer(ctx),sizes=[]
  const allocate=ctx.createBuffer.bind(ctx)
  ctx.createBuffer=(channels,n,hz)=>{
    if(channels===2)sizes.push(channels*n*4)
    return allocate(channels,n,hz)
  }
  assert.equal(sizes.length,0)
  player.play('king',50)
  const ambience=ctx.audible.map(s=>s.buffer)
  assert.equal(sizes.length,3)
  player.play('castle',50)
  player.play('monastery',50)
  player.play('king',50)
  assert.equal(ctx.master.length,2)
  assert.equal(sizes.length,4)
  assert.ok(sizes.reduce((a,b)=>a+b,0)<5*1024**2)
  const loops=ctx.audible.filter(s=>s.loop)
  assert.equal(loops.length,3)
  loops.forEach((s,i)=>assert.equal(s.buffer,ambience[i]))
  player.stop()
  t.mock.timers.tick(600)
  assert.equal(ctx.master.length,0)
  player.play('king',50)
  assert.equal(sizes.length,7)
  player.stop(true)
  player.play('king',50)
  assert.equal(sizes.length,10)
  player.stop(true)
  assert.equal(ctx.master.length,0)
})

test('one transport, smooth fades, rapid switches and resuming in mid-phrase',t=>{
  t.mock.timers.enable({apis:['setInterval','setTimeout']})
  const ctx=new Context()
  let idle=0
  const p=createPlayer(ctx,{onIdle:()=>idle++})
  p.play('castle',35)
  const n=ctx.audible.length
  assert.ok(n>0&&ctx.master.length===1)
  const master=ctx.master[0].gain
  const before=master.value
  p.play('castle',68)
  assert.ok(master.value>before&&master.smoothing>0)
  assert.equal(ctx.sources.length,n)
  ctx.currentTime=1
  p.stop()
  assert.equal(master.value,0)
  t.mock.timers.tick(600)
  assert.equal(ctx.audible.length,0)
  assert.equal(idle,1)
  p.play('castle',68)
  assert.ok(ctx.audible.some(s=>s.offset>.8))
  // Sleep for hours without replaying missed bars upon wakeup.
  const prev=ctx.sources.length
  ctx.currentTime=10000
  t.mock.timers.tick(450)
  assert.ok(ctx.sources.length>prev&&ctx.sources.length<prev+30)
  p.play('focus',68)
  p.play('monastery',68)
  p.play('king',68)
  assert.equal(ctx.master.length,2)
  t.mock.timers.tick(600)
  assert.equal(ctx.master.length,1)
  assert.equal(ctx.audible.length,3)
  assert.ok(ctx.audible.every(s=>s.loop))
  assert.equal(idle,1)
  p.stop(true)
  assert.equal(ctx.master.length,0)
  assert.equal(ctx.audible.length,0)
})

test('preferences whitelist valid values and never restore playback',()=>{
  for(const track of ['constructor','__proto__',null,[],{}]) {
    assert.deepEqual(musicPreferences({track,volume:-1}),{track:'castle',volume:42})
  }
  assert.deepEqual(musicPreferences({track:'king',volume:0,playing:true}),{track:'king',volume:0})
  assert.deepEqual(musicPreferences({track:'focus',volume:100}),{track:'focus',volume:100})
})

function install(t,key,value) {
  const prior=Object.getOwnPropertyDescriptor(globalThis,key)
  Object.defineProperty(globalThis,key,{value,configurable:true})
  t.after(()=>prior?Object.defineProperty(globalThis,key,prior):delete globalThis[key])
}
const flush=()=>new Promise(resolve=>setImmediate(resolve))
function ui(t,AudioContext,effects=()=>false) {
  const doc=Object.assign(new EventTarget(),{hidden:false,querySelectorAll:()=>[]})
  let saved=JSON.stringify({track:'monastery',volume:32,playing:true})
  install(t,'document',doc)
  install(t,'window',new EventTarget())
  install(t,'AudioContext',AudioContext)
  install(t,'localStorage',{getItem:()=>saved,setItem:(key,v)=>{
    assert.equal(key,'chess-academy-web.music')
    saved=v
  }})
  const slider={value:'32',setAttribute(){}},toggle={dataset:{}},options={},alert={}
  const parts={'#music-volume':slider,'[data-music-toggle]':toggle,'.music-options':options,'.music-alert':alert,output:{}}
  const modal={dataset:{},querySelector:q=>q==='.music-controls'?modal:parts[q]}
  function showDialog(name,title,markup) {
    Object.assign(modal,{open:true,markup,title})
    modal.dataset.dialog=name
  }
  const controller=musicController({modal,showDialog,effects})
  return {toggle,slider,options,modal,alert,controller,saved:()=>JSON.parse(saved)}
}

test('music starts on Play only, shares the effects context, sleeps on hide and remembers only preferences',async t=>{
  t.mock.timers.enable({apis:['setInterval','setTimeout']})
  const contexts=[]
  const {toggle,slider,options,modal,controller,saved}=ui(t,class extends Context {
    constructor(){super();contexts.push(this)}
  })
  controller.open()
  assert.match(modal.markup,/value="monastery" checked/)
  assert.equal(modal.markup.match(/type="radio"/g).length,4)
  options.onchange({target:{value:'castle'}})
  assert.equal(contexts.length,0)
  toggle.onclick()
  await flush()
  const ctx=contexts[0]
  t.after(()=>{ctx.state='closed'})
  assert.ok(ctx.audible.length)
  enableAudio()
  moveSound(false,false)
  assert.equal(contexts.length,1)
  assert.equal(ctx.taps.length,1)
  assert.equal(ctx.taps[0].to.to,ctx.destination)
  slider.value='74'
  slider.oninput()
  slider.onchange()
  assert.deepEqual(saved(),{track:'castle',volume:74})
  modal.open=false
  document.hidden=true
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(ctx.audible.length,0)
  assert.equal(ctx.state,'suspended')
  document.hidden=false
  document.dispatchEvent(new Event('visibilitychange'))
  await flush()
  assert.ok(ctx.audible.length)
  controller.open()
  slider.value='0'
  slider.oninput()
  t.mock.timers.tick(600)
  assert.equal(ctx.audible.length,0)
  slider.value='38'
  slider.oninput()
  await flush()
  assert.ok(ctx.audible.length)
  toggle.onclick()
  t.mock.timers.tick(600)
  window.dispatchEvent(new Event('pagehide'))
  window.dispatchEvent(new Event('pageshow'))
  await flush()
  assert.equal(ctx.state,'suspended')
  assert.equal(ctx.audible.length,0)
  assert.equal(contexts.length,1)
  // A slow resume cannot restart music after a second click.
  let resume
  ctx.resume=()=>new Promise(resolve=>{resume=resolve})
  toggle.onclick()
  toggle.onclick()
  resume()
  await flush()
  assert.equal(ctx.audible.length,0)
})

test('opponent taps resume without a click with music off, paused or muted',async t=>{
  t.mock.timers.enable({apis:['setInterval','setTimeout']})
  const contexts=[]
  const {controller,toggle,slider}=ui(t,class extends Context {
    constructor(){super();contexts.push(this)}
  },()=>true)
  const hidden=value=>{
    document.hidden=value
    document.dispatchEvent(new Event('visibilitychange'))
  }
  controller.open()
  hidden(true)
  hidden(false)
  assert.equal(contexts.length,0,'returning never creates a new context')
  enableAudio()
  const ctx=contexts[0]
  t.after(()=>{ctx.state='closed'})
  const opponentTurn=async()=>{
    const before=ctx.taps.length
    hidden(true)
    assert.equal(ctx.state,'suspended')
    hidden(false)
    await flush()
    moveSound(false,false)
    assert.equal(ctx.taps.length,before+1)
    assert.equal(ctx.audible.length,0,'move effects resume without restarting the music')
    assert.equal(contexts.length,1)
  }
  await opponentTurn()
  toggle.onclick()
  await flush()
  toggle.onclick()
  t.mock.timers.tick(600)
  await opponentTurn()
  toggle.onclick()
  await flush()
  slider.value='0'
  slider.oninput()
  await opponentTurn()
})

test('an unavailable audio device leaves the controls usable',async t=>{
  const {controller,toggle,alert}=ui(t,class {constructor(){throw Error('Unavailable')}})
  controller.open()
  const play=toggle.dataset.label
  toggle.onclick()
  await flush()
  assert.equal(toggle.dataset.label,play)
  assert.ok(!alert.hidden&&alert.textContent)
})
