// Choose once at startup so the UI, engine notes and SAN share a locale.
const storageKey='academy-language'
export function pickLanguage(value) {
  return /^es(?:-|$)/i.test(value)?'es':'en'
}
function preference() {
  try {
    const urlLanguage=new URL(globalThis.location?.href??'https://localhost/').searchParams.get('lang')
    if(urlLanguage==='en'||urlLanguage==='es') return urlLanguage
    const saved=globalThis.localStorage?.getItem(storageKey)
    if(saved==='es'||saved==='en') return saved
  } catch {}
  // Keep the content tools independent of the language of the build machine.
  return typeof window==='undefined'?'es':pickLanguage(globalThis.navigator?.language)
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
export function translatePage() {
  if(!document.documentElement) return
  document.documentElement.lang=language
  if(language!=='en') return
  document.title='Chess Academy · Learn chess'
  const attr=(selector,name,value)=>document.querySelector(selector)?.setAttribute(name,value)
  attr('meta[name=description]','content','Learn chess on the board through lessons, tactics and games. Your progress stays in this browser.')
  for(const [selector,label] of Object.entries({
    '#nav':'Sections','#board':'Chessboard','#panel':'Activity','#progress':'My progress',
    '#reset-camera':'Reset camera','#language':'Cambiar a español','[data-home-open]':'Chess Academy · Home'
  })) attr(selector,'aria-label',label)
  attr('#language','lang','es')
  attr('#language','title','Cambiar a español')
  attr('#reset-camera','title','Reset camera')
  for(const [selector,text] of Object.entries({
    '.skip':'Skip to the activity','#language':'ES','.coach':'Coach','.drag-help':'Drag the background',
    'label[for=tilt]':'Tilt','#inspect':'View pieces',
    '#instructions':'Use the arrow keys to explore the board. Press Enter or Space to select a piece and its destination.',
    '#live':'Preparing the board…','#decision [value=no]':'Cancel','#decision [value=yes]':'Accept'
  })) {
    const element=document.querySelector(selector)
    if(element) element.textContent=text
  }
}
