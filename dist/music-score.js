// Three original scores. Pitches are MIDI note numbers. The six pulses in
// each castle measure are eighth notes, the others are quarter notes.
const pulse={castle:60/156,monastery:60/55,focus:60/53}
export const measure=track=>pulse[track]*(track==='castle'?6:4)

// D Dorian. The harp holds the open fifths while the lute alternates between
// two picking patterns. Leave space between the answering flute phrases.
const strings={
  D:[38,45,50,53,57,62,69], C:[36,43,48,52,55,60,67],
  G:[43,50,55,59,62,67,71], A:[33,40,52,57,60,64,69],
  F:[41,48,53,57,60,65,69], E:[40,47,52,55,59,64,67]
}
const procession=['DCGDFCAD','DCGDFCAD','FACGEDAD','DFCGFAED','FACGEDAD','DCGDFCAD']
const air=[
  [[0,69,2.7],[3,72,1.8],[5,74,.86]], [[0,76,3.8],[4,72,1.3]],
  [[.5,71,1.35],[2,69,.9],[3,67,2.6]], [[0,69,4.35]],
  [[2,65,.92],[3,69,2.6]], [[0,67,1.7],[2,64,.85],[3,67,2.72]],
  [[0,69,2.7],[3,67,.85],[4,64,1.66]], [[0,62,4.12]]
]
const reply=[
  [[0,72,2.88],[3,69,2.5]], [[0,64,2.68],[3,69,1.8],[5,71,.87]],
  [[0,72,2.88],[3,76,2.9]], [[0,74,3.4]],
  [[1,71,1.8],[3,67,2.5]], [[0,65,1.94],[2,64,.8],[3,62,2.2]],
  [[0,64,2.9],[3,60,1.48]], [[0,62,3.9]]
]
function castle(bar,play) {
  const part=Math.floor(bar/8)%procession.length, i=bar%8
  const p=strings[procession[part][i]]
  const lead=part===1||part===5?air:part===2||part===4?reply:null
  const cadence=i===7
  play('harp',p[0],0,6.6,.68,-.22)
  if(bar%2===0||part===3) play('harp',p[1],.11,4.7,.42,-.22)
  const pattern=part===3?[2,4,5,3,4,5]:i%2?[2,4,3,5,4,3]:[2,3,4,5,3,4]
  for(let n=0;n<6;n++) {
    if((n===2&&lead)||(n===5&&part===0)||(cadence&&n>=4)) continue
    const weight=n===0 ? .8 : n===3 ? .7 : .45
    play('lute',p[pattern[n]],n+(n%3===1 ? .06 : .02),3.7,weight,.22)
  }
  if(lead) {
    for(const [at,n,d] of lead[i])
      play('flute',n,at+.07,d,d<1 ? .29 : .41,-.04)
  } else {
    play('harp',p[i%2?5:6],i%2?1.58:3.11,5.1,.64,-.26)
    if(i===2||i===5)play('harp',p[4],4.74,3.8,.46,-.26)
  }
}

// A slowly unfolding felt piano study. The right hand keeps common tones
// while the bass travels under it, and gently anticipates the next cadence.
const piano=[
  [41,48,57,64,67],[40,48,55,60,64],[38,45,53,60,64],[33,40,55,60,64],
  [36,43,52,59,62],[31,38,53,57,62],[40,47,55,62,67],[43,50,57,60,67]
]
const voicings=['01230457','31250472','04632075','31042574']
const bells=[72,67,69,64,67,69,71,62]
function monastery(bar,play) {
  const part=Math.floor(bar/8)%4, i=bar%8
  const index=Number(voicings[part][i]), p=piano[index]
  play('piano',p[0],0,4.7,.56,-.27)
  if(i%4!==3) play('piano',p[1],.48,3.95,.35,-.19)
  play('piano',p[2],.99,3.1,.43,-.04)
  if(part===0||part===3) {
    play('piano',p[3],1.062,3.54,.56,.11)
    if(i%2===0) play('piano',p[4],2.65,2.16,.41,.19)
    if(i===3||i===6) play('piano',bells[index],3.29,1.83,.48,.26)
  } else {
    play('piano',p[4],.17,4.35,.49,.16)
    play('piano',p[3],1.52,2.73,.41,.11)
    if(i!==7) play('piano',bells[index],2.04,2.51,.64,.24)
    if(i%2===0) play('piano',p[4],3.38,1.94,.39,.2)
    if(part===2&&i%2) play('piano',p[2]+12,3,1.62,.35,.21)
  }
}

const horizons=[[45,52,64],[41,48,60],[36,43,55],[43,50,62]]
const thread=[69,67,64,60,62,67,64,62,72,69,64,67,62,64,60,55]
function focus(bar,play) {
  const i=bar%16, cycle=Math.floor(bar/16)%2
  const p=horizons[Math.floor(i/4)]
  play('pad',p[0],0,4.18,.37,-.17)
  play('pad',p[1],.28,4.35,.27,.15)
  if(i%4===0) play('glass',p[2],.04,3.67,.43,-.23)
  if(i%4!==3) play('glass',thread[(i+cycle*4)%16],i%2 ? .86 : 1.55,3.4,.43,.18)
  if((i+cycle)%3===0) play('glass',p[1]+12,2.96,2.86,.31,-.1)
}

export function score(track,bar) {
  const events=[], unit=pulse[track]
  function play(voice,pitch,beat,length,level,pan) {
    // Reproducible, small timing and dynamic differences on each pass.
    const n=bar*6.8+events.length*11.72
    const offset=Math.max(0,beat*unit+.012*Math.sin(n))
    events.push({voice,pitch,offset,duration:length*unit,level:level*(1+.07*Math.cos(n*3)),pan})
  }
  if(track==='castle')castle(bar,play)
  if(track==='monastery')monastery(bar,play)
  if(track==='focus')focus(bar,play)
  return events.sort((a,b)=>a.offset-b.offset)
}
