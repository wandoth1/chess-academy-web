// Worker entry of the read probe. Without both settings every request is
// refused. A Worker entry may only export handlers.
import {probe} from './probe-handler.mjs'

let built,settings
export default {
  fetch(request,env) {
    const next=env.PROBE_KEY_SHA256+'/'+env.PROBE_KEY_EXPIRES
    if(next!==settings) {
      settings=next
      built=probe({keyHash:env.PROBE_KEY_SHA256,expires:Number(env.PROBE_KEY_EXPIRES),
        perMinute:Number(env.PROBE_PER_MINUTE)||60})
    }
    return built(request)
  }
}
