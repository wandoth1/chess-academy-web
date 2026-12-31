// Test only, preloaded with --import: notes for every process started whether it
// would receive the marker.
import childProcess from 'node:child_process'
import {appendFileSync} from 'node:fs'
import {syncBuiltinESMExports} from 'node:module'

const file=process.env.SPY_FILE,marker=process.env.SPY_MARKER
for(const how of ['spawn','spawnSync','execFile','execFileSync','exec','execSync','fork']) {
  const real=childProcess[how]
  childProcess[how]=function(command,...rest) {
    const options=rest.find(x=>x && typeof x==='object' && !Array.isArray(x))
    const env=options?.env??process.env
    appendFileSync(file,JSON.stringify({how,program:String(command).split(/[\\/]/).pop(),
      leak:Object.values(env).some(v=>String(v).includes(marker))})+'\n')
    return real.call(this,command,...rest)
  }
  for(const symbol of Object.getOwnPropertySymbols(real)) childProcess[how][symbol]=real[symbol]
}
syncBuiltinESMExports()
