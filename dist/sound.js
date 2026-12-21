// Short synthesized wooden taps. No network, autoplay or system-volume changes.
let audio
// Effects and music share one clock, with separate gain paths. Only user
// actions request a context. Importing the page never starts an audio device.
export function audioContext() {
  if(!audio||audio.state==='closed') audio=new AudioContext()
  return audio
}
export function suspendAudio() {
  if(!audio||audio.state==='closed')return null
  const running=audio.state==='running'
  audio.suspend().catch(()=>{})
  // Return only an already unlocked device. Restoring move sounds on
  // visibility must never create a context or enable previously silent audio.
  return running?audio:null
}
export function enableAudio() {
  if(globalThis.document?.hidden)return
  try {
    const ctx=audioContext()
    if(ctx.state!=='running') ctx.resume().catch(()=>{})
  } catch {}
}
export function moveSound(capture,check) {
  if(audio?.state!=='running') return
  const tap=(frequency,delay,length)=>{
    const t=audio.currentTime+delay,osc=audio.createOscillator(),gain=audio.createGain()
    osc.type='sine'
    osc.frequency.setValueAtTime(frequency,t)
    osc.frequency.exponentialRampToValueAtTime(frequency*.54,t+length)
    gain.gain.setValueAtTime(.0001,t)
    gain.gain.exponentialRampToValueAtTime(.10,t+.004)
    gain.gain.exponentialRampToValueAtTime(.0001,t+length)
    osc.connect(gain).connect(audio.destination)
    osc.start(t)
    osc.stop(t+length+.01)
  }
  tap(capture?300:440,0,.088)
  if(capture) tap(225,.065,.09)
  if(check) tap(925,.13,.21)
}
