// Short synthesized wooden taps. No network, autoplay or system-volume changes.
let audio
export function enableAudio() {
  try {
    audio??=new AudioContext()
    if(audio.state==='suspended') audio.resume().catch(()=>{})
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
