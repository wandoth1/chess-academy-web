// The tour is a browser preference, independent of any student's profile.
// Keep separate keys so marking an invitation seen cannot erase a choice
// made in another tab.
const seenKey='academy-tour-seen'
const levelKey='academy-tour-level'
const validLevel=value=>['new','rules','regular','advanced'].includes(value)
const memory=new Map()

function read(key,valid) {
  // A fallback is present only if a newer write to the primary store failed.
  // It wins even when a read-only localStorage still has an older preference.
  if(memory.has(key)) return memory.get(key)
  for(const name of ['sessionStorage','localStorage']) {
    try {
      const value=globalThis[name]?.getItem(key)
      if(valid(value)) return value
    } catch {}
  }
  return null
}

function write(key,value) {
  for(const name of ['localStorage','sessionStorage']) {
    try {
      const store=globalThis[name]
      if(!store) continue
      store.setItem(key,value)
      if(store.getItem(key)!==value) continue
    } catch {continue}
    memory.delete(key)
    if(name==='localStorage') {
      try {globalThis.sessionStorage?.removeItem(key)} catch {}
    }
    return
  }
  memory.set(key,value)
}

export function tourState() {
  return {
    entry({existing,blocked}={}) {
      if(blocked || read(seenKey,v=>v==='1')) return 'none'
      return existing?'invite':'welcome'
    },
    seen() {write(seenKey,'1')},
    choose(level) {
      if(!validLevel(level)) return false
      write(levelKey,level)
      return true
    },
    level() {return read(levelKey,validLevel)}
  }
}
