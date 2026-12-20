// Choose once at startup so the UI, engine notes and SAN share a locale.
const storageKey='academy-language'
export function pickLanguage(value) {
  return value==='en'?'en':'es'
}
function preference() {
  try {
    const saved=globalThis.localStorage?.getItem(storageKey)
    if(saved==='es'||saved==='en') return saved
  } catch {}
  if(typeof window!=='undefined' && /^en(?:-|$)/i.test(globalThis.navigator?.language||'')) return 'en'
  return 'es'
}
export const language=preference()
export const tr=(es,en)=>language==='en'?en:es
export function saveLanguage(code) {
  if(code!=='es'&&code!=='en') return false
  try {
    globalThis.localStorage.setItem(storageKey,code)
    return true
  } catch {return false}
}
