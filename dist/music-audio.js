import {score,measure} from './music-score.js'

// The music is rendered from scratch, one register at a time. A note uses a
// single Web Audio source. Partial oscillators run only when a new register
// is first needed, not continuously on the student's audio thread.
const rate=24000
const tau=2*Math.PI
const frequency=midi=>440*2**((midi-69)/12)
function noise(seed) {
  return ()=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    return seed/2147483648-1
  }
}

// A damped resonator with an exact starting phase and exponential decay.
function partial(data,hz,level,decay,phase=0) {
  const w=tau*hz/rate, radius=Math.exp(-1/(rate*decay))
  const a=2*radius*Math.cos(w), b=radius*radius
  let y=level*Math.sin(phase-w)/radius, prev=level*Math.sin(phase-2*w)/b
  const end=Math.min(data.length,Math.floor(decay*rate*9))
  for(let i=0;i<end;i++) {
    const next=a*y-b*prev
    data[i]+=next
    prev=y
    y=next
  }
}

const timbres={
  lute:{seconds:2.16,attack:.006,decay:.41,partials:[1,.62,.48,.35,.13,.048,.095,.08,.04,.027]},
  harp:{seconds:4.2,attack:.019,decay:1.04,partials:[1,.48,.24,.055,.14,.08,.027,.02]},
  piano:{seconds:5.7,attack:.012,decay:1.61,partials:[1,.61,.29,.12,.065,.044,.023,.013]},
  flute:{seconds:2.65,attack:.10},
  pad:{seconds:6.25,attack:.87},
  glass:{seconds:4.2,attack:.042}
}

function pluck(data,t,pitch,voice) {
  const f=frequency(pitch), piano=voice==='piano', lute=voice==='lute'
  const rnd=noise(pitch*897)
  const stretch=piano ? .00024 : .00006
  t.partials.forEach((v,i)=>{
    const n=i+1
    const hz=n*f*Math.sqrt(1+stretch*(n*n-1))
    if(hz>8800) return
    const decay=t.decay*2**((56-pitch)/66)/(1+.28*i)
    const phase=rnd()*.62
    partial(data,hz,v,decay,phase)
    // Paired strings drift slightly against one another. The felt piano
    // has a third, softly struck unison above the bass register.
    if(piano||lute) partial(data,hz*(lute?1.0021:1.00096),v*.51,decay*.88,phase+.36)
    if(piano&&pitch>=48) partial(data,hz*.9987,v*.34,decay*1.07,phase-.33)
  })
  let body=0
  for(let i=0;i<rate*.072;i++){
    body+=.35*(rnd()-body)
    data[i]+=body*(lute ? .41:.21)*Math.exp(-i/(rate*(piano ? .013:.006)))
  }
  if(piano)partial(data,119,.085,.034)
}

function breath(data,f) {
  const rnd=noise(52335)
  let phase=0,air=0
  for(let i=0;i<data.length;i++){
    const t=i/rate
    const pitch=1+.0032*Math.sin(tau*4.92*t)*Math.min(1,t*1.4)-.008*Math.exp(-32*t)
    phase+=tau*f*pitch/rate
    air+=.39*(rnd()-air)
    data[i]=(.93+.04*Math.sin(tau*4.8*t))*(Math.sin(phase)+.15*Math.sin(phase*2)+
      .062*Math.sin(phase*3)+air*(.046+.35*Math.exp(-29*t)))
  }
}

export function instrument(voice,pitch) {
  const t=timbres[voice], f=frequency(pitch)
  const data=new Float32Array(t.seconds*rate)
  if(t.partials) pluck(data,t,pitch,voice)
  if(voice==='flute') breath(data,f)
  if(voice==='pad') {
    partial(data,f,1,7)
    partial(data,f*1.003,.53,5,.8)
    partial(data,f*.998,.47,6,-.5)
    partial(data,f*2.001,.17,4)
  }
  if(voice==='glass') {
    partial(data,f,1,1.12)
    partial(data,f*2,.24,.62)
    partial(data,f*2.998,.08,.35)
    partial(data,f*4.15,.016,.095)
  }
  const fade=rate*(voice==='pad' ? .95:.085)
  let max=0
  for(let i=0;i<data.length;i++){
    const envelope=Math.min(1,i/(rate*t.attack),(data.length-1-i)/fade)
    data[i]*=envelope*envelope*(3-2*envelope)
    max=Math.max(max,Math.abs(data[i]))
  }
  const level=voice==='flute' ? .39:voice==='pad' ? .56:.79
  for(let i=0;i<data.length;i++) data[i]*=level/max
  return data
}

// Independent, incommensurate stereo loops. Roll the extra half-second back
// over the opening with an equal-power splice, so no reset makes a tick.
export function weather(ctx,kind) {
  const hz=16000
  const config={rain:[9.13,.061],wind:[13.71,.067],fire:[7.37,.074]}[kind]
  const n=Math.round(config[0]*hz), fade=hz/2
  const buffer=ctx.createBuffer(2,n,hz)
  for(let channel=0;channel<2;channel++){
    const rnd=noise(n+channel*75291)
    const temp=new Float32Array(n+fade)
    let fine=0,body=0,low=0,gust=0,spark=0
    for(let i=0;i<temp.length;i++) {
      const white=rnd()
      fine+=.43*(white-fine)
      body+=.11*(fine-body)
      low+=.032*(body-low)
      gust+=.00017*(low-gust)
      if(kind==='rain') {
        spark=Math.abs(white)>.99914 ? .16:spark*.952
        temp[i]=.43*fine+.42*body+spark*white
      } else if(kind==='wind'){
        temp[i]=(low*.63+body*.37)*(.65+.33*Math.sin(.000079*i+channel*.71)+gust*7)
      } else {
        if(Math.abs(white)>.99969) spark=.24+.34*Math.abs(rnd())
        spark*=.981
        temp[i]=low+.24*body+spark*(white*.78+fine*.22)
      }
    }
    const a=buffer.getChannelData(channel)
    let energy=0
    for(let i=0;i<n;i++) {
      const t=i*Math.PI/(2*fade)
      a[i]=i<fade?temp[i]*Math.sin(t)+temp[i+n]*Math.cos(t):temp[i]
      energy+=a[i]*a[i]
    }
    const gain=config[1]/Math.sqrt(energy/n)
    for(let i=0;i<n;i++) a[i]=Math.min(.7,Math.max(-.7,a[i]*gain))
  }
  return buffer
}

// A short stereo stone-room response with sparse early reflections. It is
// independent of the chess taps, which always go directly to the destination.
function reflection(ctx) {
  const hz=ctx.sampleRate
  const ir=ctx.createBuffer(2,Math.round(hz*2.38),hz)
  for(let c=0;c<2;++c) {
    const a=ir.getChannelData(c), rnd=noise(851+c*612)
    let soft=0
    for(let i=Math.round(hz*.036);i<a.length;i++){
      soft+=.43*(rnd()-soft)
      a[i]=soft*.034*Math.sqrt(48000/hz)*Math.exp(-i*3.1/hz)
    }
    for(const [t,g] of [[.023,.39],[.057,-.26],[.086,.16],[.134,.14]])
      a[Math.round(hz*(t+rnd()*.006))]+=g
  }
  return ir
}

function sample(ctx,bank,voice,pitch) {
  // A range of at most two semitones keeps the attack and timbre natural.
  const key=voice==='flute'?pitch:Math.round(pitch/4)*4
  const name=voice+key
  if(!bank.has(name)){
    const data=instrument(voice,key)
    const b=ctx.createBuffer(1,data.length,rate)
    b.getChannelData(0).set(data)
    bank.set(name,b)
  }
  return {buffer:bank.get(name),speed:2**((pitch-key)/12)}
}

function note(ctx,lane,event,time) {
  const {voice,pitch,duration,pan,level}=event
  if(time+duration<=ctx.currentTime) return
  const {buffer,speed}=sample(ctx,lane.bank,voice,pitch)
  const start=Math.max(ctx.currentTime+.006,time), elapsed=start-time
  if(elapsed*speed>=buffer.duration||elapsed>=duration) return
  const source=ctx.createBufferSource(), gain=ctx.createGain(), stereo=ctx.createStereoPanner()
  source.buffer=buffer
  source.playbackRate.value=speed
  stereo.pan.value=pan
  gain.gain.setValueAtTime(level,start)
  gain.gain.setTargetAtTime(0,time+duration,voice==='flute' ? .042:voice==='pad' ? .31:.105)
  source.connect(gain).connect(stereo).connect(lane.mix)
  source.onended=()=>{
    lane.sources.delete(source)
    source.disconnect()
    gain.disconnect()
    stereo.disconnect()
  }
  source.start(start,elapsed*speed)
  source.stop(time+duration+(voice==='pad'?1.9:.64))
  lane.sources.add(source)
}

// One impulse and three weather buffers per audio device, built lazily.
// Audio nodes and instrument banks still belong exclusively to their track.
// Release the shared samples as well on pause, mute or leaving the page.
const roomBuffers=new WeakMap()
function sharedBuffer(ctx,key) {
  let samples=roomBuffers.get(ctx)
  if(!samples)roomBuffers.set(ctx,samples={})
  return samples[key]??=(key==='hall'?reflection(ctx):weather(ctx,key))
}

function startAmbience(ctx,lane,offset) {
  for(const kind of ['fire','rain','wind']){
    const source=ctx.createBufferSource()
    source.buffer=sharedBuffer(ctx,kind)
    source.loop=true
    source.connect(lane.mix)
    source.start(ctx.currentTime+.01,offset%source.buffer.duration)
    lane.sources.add(source)
  }
}

function schedule(ctx,lane) {
  const seconds=measure(lane.track)
  // After a long frame or a laptop sleep, skip elapsed measures. Notes are
  // always timed by the audio clock, not a series of JavaScript timeouts.
  lane.bar=Math.max(lane.bar,Math.floor((ctx.currentTime-lane.origin)/seconds)-1)
  while(lane.origin+lane.bar*seconds<ctx.currentTime+1.4) {
    const time=lane.origin+lane.bar*seconds
    for(const event of score(lane.track,lane.bar))note(ctx,lane,event,time+event.offset)
    lane.bar++
  }
}

function dispose(lane) {
  if(!lane) return
  for(const s of lane.sources) {
    s.onended=null
    s.stop()
    s.disconnect()
  }
  lane.sources.clear()
  lane.bank.clear()
  for(const node of lane.nodes) node.disconnect()
}

const gainAt=percent=>.41*(Math.max(0,Math.min(100,percent))/100)**1.28
export function createPlayer(ctx,{onIdle=()=>{},onError=()=>{}}={}) {
  let active,tail,release,timer,resumeAt=0,lastTrack
  function stop(now=false) {
    if(now)roomBuffers.delete(ctx)
    if(!now&&!active) {
      if(!tail) {
        roomBuffers.delete(ctx)
        onIdle()
      }
      return
    }
    clearInterval(timer)
    clearTimeout(release)
    dispose(tail)
    tail=null
    if(!active)return
    resumeAt=Math.max(0,ctx.currentTime-active.origin)
    lastTrack=active.track
    tail=active
    active=null
    if(now){
      dispose(tail)
      tail=null
      return
    }
    tail.output.gain.setTargetAtTime(0,ctx.currentTime,.079)
    release=setTimeout(()=>{
      dispose(tail)
      tail=null
      if(!active) {
        roomBuffers.delete(ctx)
        onIdle()
      }
    },520)
  }
  function volume(value) {
    active?.output.gain.setTargetAtTime(gainAt(value),ctx.currentTime,.037)
  }
  function play(track,value) {
    if(active?.track===track)return volume(value)
    if(active)stop()
    const offset=lastTrack===track?resumeAt:0
    const mix=ctx.createGain(), output=ctx.createGain()
    const lane=active={track,mix,output,bar:0,nodes:[mix,output],sources:new Set(),bank:new Map()}
    try {
      output.gain.setValueAtTime(0,ctx.currentTime)
      // Match the denser three-instrument arrangement to the solo pieces.
      mix.gain.value=track==='castle' ? .7 : 1
      mix.connect(output).connect(ctx.destination)
      if(track==='king'){
        lane.origin=ctx.currentTime-offset
        startAmbience(ctx,lane,offset)
      } else {
        const hall=ctx.createConvolver(), wet=ctx.createGain()
        lane.nodes.push(hall,wet)
        hall.normalize=false
        hall.buffer=sharedBuffer(ctx,'hall')
        wet.gain.value=track==='monastery' ? .58:.35
        mix.connect(hall).connect(wet).connect(output)
        lane.origin=ctx.currentTime+.048-offset
        schedule(ctx,lane)
        timer=setInterval(()=>{
          if(active!==lane)return
          try {schedule(ctx,lane)} catch {stop(true);onError()}
        },420)
      }
      output.gain.setTargetAtTime(gainAt(value),ctx.currentTime,tail ? .145:.08)
    } catch(error) {
      stop(true)
      throw error
    }
  }
  return {play,volume,stop}
}
