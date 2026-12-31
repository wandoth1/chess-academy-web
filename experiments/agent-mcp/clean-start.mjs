// Imported FIRST by every entry point. It empties this process's environment of
// everything a client could not have, so that whatever is started afterwards,
// by us or by a library (esbuild, workerd, taskkill, a client), cannot inherit
// keys or session variables of other projects.
import {clientEnv} from './client-env.mjs'

// The one secret an entry point is given: taken out before anything starts.
export const probeKey=process.env.PROBE_KEY
// NODE_TEST_CONTEXT only tells a test file how to report to its runner.
const keep=clientEnv({NODE_TEST_CONTEXT:process.env.NODE_TEST_CONTEXT})
for(const name of Object.keys(process.env)) if(keep[name]===undefined) delete process.env[name]
