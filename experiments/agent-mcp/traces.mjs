// What a match can leave behind: its temporary folders and seat pipes. Another
// match running at the same time would be counted too.
import {readdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'

const outputs=fileURLToPath(new URL('../../outputs/',import.meta.url))
const data=()=>{try {return readdirSync(outputs).filter(name=>name.startsWith('agents-'))} catch {return []}}
const own=name=>/^chess-(seat|client|agent)-/.test(name)
export const traces=()=>[...readdirSync(tmpdir()).filter(own),...data(),
  ...(process.platform==='win32'?readdirSync('\\\\.\\pipe\\').filter(own):[])]
export const newTraces=before=>traces().filter(name=>!before.includes(name))
  // The full name of a pipe is the key to a seat: only its kind is told.
  .map(name=>name.startsWith('chess-agent-')?'una tubería':name)
