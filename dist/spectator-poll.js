// A changed position is checked promptly, then a quiet game costs fewer calls.
// A running clock makes a stale board misleading, so a timed game is checked
// every ten seconds.
export function spectatorDelay(unchanged,timed=false) {
  return timed?10000:unchanged===0?15000:unchanged===1?20000:30000
}
