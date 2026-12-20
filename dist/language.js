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
// Theme keys also occur in saved profiles and in the Lichess catalogue.
const themes=new Map(Object.entries({
  'Todos':'All','Mate en 1':'Mate in 1','Mate en 2':'Mate in 2','Pieza sin defensa':'Hanging piece',
  'Ataque doble':'Double attack','Clavada':'Pin','Enfilada':'Skewer','Ataque a la descubierta':'Discovered attack',
  'Captura del defensor':'Capturing the defender','Desviación':'Deflection','Pieza atrapada':'Trapped piece',
  'Tu jugada':'Your move'
}))
export const themeLabel=theme=>tr(theme,themes.get(theme)??theme)
export function saveLanguage(code) {
  if(code!=='es'&&code!=='en') return false
  try {
    globalThis.localStorage.setItem(storageKey,code)
    return true
  } catch {return false}
}
