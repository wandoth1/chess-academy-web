// Time controls shared by both room servers, the player's board and the
// spectator page. The server is the only authority. Browsers only animate
// the last snapshot with their monotonic timer, never with the device time.
export const timeControls=Object.freeze(['3+0','3+2','5+0','5+3','10+0','10+5'])
// A turn starts when its player receives the position, or this long after the
// previous move, whichever happens first.
export const deliveryGrace=3000
// White's first running turn allows longer: White may not be back yet. It
// still starts by itself, so leaving never stops a clock.
export const firstTurnGrace=60_000
// Each first move has no running clock, only this long to be made. A game
// that misses it closes without a result.
export const firstMoveTime=300_000
// Readers wait this long past zero before closing a game, so that a move
// received in time and still being committed wins the race.
export const flagMargin=1500

const whole=(n,max=1e9)=>Number.isSafeInteger(n)&&n>=0&&n<=max
export const initialTime=control=>Number(control.split('+')[0])*60_000
export const increment=control=>Number(control.split('+')[1])*1000
export function newClock(control) {
  const time=initialTime(control)
  return {control,w:time,b:time,since:null}
}
// Stored form. Never guess a missing or damaged value.
export function validClock(c) {
  return !!c && timeControls.includes(c.control) && whole(c.w) && whole(c.b) &&
    (c.since===null || whole(c.since,Number.MAX_SAFE_INTEGER))
}
// Public form: time left when the answer was built, the side whose clock is
// running and the delay before it starts. A null delay means "not yet".
export function validSnapshot(c) {
  return !!c && timeControls.includes(c.control) && whole(c.w) && whole(c.b) &&
    (c.running===null || c.running==='w' || c.running==='b') &&
    (c.wait===null || c.running!==null && whole(c.wait,firstTurnGrace)) &&
    (c.opening===undefined || c.running===null && whole(c.opening,firstMoveTime))
}
export function timeLeft(clock,side,now) {
  if(clock.running!==side || clock.wait===null) return clock[side]
  return Math.max(0,clock[side]-Math.max(0,now-clock.at-clock.wait))
}
export const openingLeft=(clock,now)=>Math.max(0,clock.opening-Math.max(0,now-clock.at))
// How long until the running clock reaches zero, or null if none is running.
export function untilFlag(clock,now) {
  if(clock?.opening!==undefined) return openingLeft(clock,now)
  if(!clock?.running || clock.wait===null) return null
  return timeLeft(clock,clock.running,now)+Math.max(0,clock.wait-(now-clock.at))
}
export const lowTime=control=>Math.max(10_000,Math.min(30_000,initialTime(control)/10))
export function formatClock(ms) {
  // Tenths only in the last ten seconds. Round up so 0 means fallen.
  if(ms<10_000) return (Math.ceil(ms/100)/10).toFixed(1)
  const seconds=Math.ceil(ms/1000)
  return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')
}
