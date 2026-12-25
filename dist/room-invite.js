import {tr} from './language.js'

export function secondPlayerURL(origin=globalThis.location?.origin) {
  try {
    const url=new URL(origin)
    if(!['http:','https:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)) return null
    const host=url.hostname==='localhost'?'127.0.0.1':'localhost'
    return url.protocol+'//'+host+(url.port?':'+url.port:'')+'/'
  } catch {return null}
}

export function inviteLink(code,origin=globalThis.location?.origin) {
  if(typeof code!=='string'||!/^[A-HJ-NP-Z2-9]{6}$/.test(code))return null
  try {
    const url=new URL(origin)
    if(!['http:','https:'].includes(url.protocol))return null
    // Neither account data nor the page's query or fragment belongs in an invitation.
    return (secondPlayerURL(origin)||url.origin+'/')+'#join='+code
  } catch {return null}
}

export async function copyInvite(text) {
  if(typeof text!=='string'||!text)return false
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {return false}
}

export async function shareInvite(code) {
  const url=inviteLink(code)
  if(!url)return 'manual'
  try {
    // Keep the native sheet in the click's user activation. A dismissed sheet
    // must not silently overwrite the clipboard.
    const data={title:'Chess Academy',text:tr('¿Jugamos al ajedrez?','Shall we play chess?'),url}
    if(typeof navigator.share==='function'&&(!navigator.canShare||navigator.canShare(data))) {
      await navigator.share(data)
      return 'shared'
    }
  } catch (error) {
    if(error?.name==='AbortError')return 'cancelled'
  }
  return await copyInvite(url)?'copied':'manual'
}

function qrImage(QR,url) {
  // A URL origin is already ASCII (including internationalized domains).
  // Automatic symbol size, level M, and a four-module quiet zone on every side.
  const qr=new QR(0,0)
  qr.addData(url)
  qr.make()
  const n=qr.getModuleCount()
  const create=(name,attrs)=>{
    const node=document.createElementNS('http://www.w3.org/2000/svg',name)
    for(const [key,value] of Object.entries(attrs))node.setAttribute(key,value)
    return node
  }
  const svg=create('svg',{viewBox:'0 0 '+(n+8)+' '+(n+8),'shape-rendering':'crispEdges','aria-hidden':'true'})
  let path=''
  for(let row=0;row<n;row++) {
    for(let x=0;x<n;) {
      if(!qr.isDark(row,x)) {x++;continue}
      const start=x
      while(x<n&&qr.isDark(row,x))x++
      path+='M'+(start+4)+' '+(row+4)+'h'+(x-start)+'v1h-'+(x-start)+'z'
    }
  }
  svg.append(create('rect',{width:'100%',height:'100%',fill:'white'}),create('path',{d:path,fill:'black'}))
  return svg
}

let active=null, generation=0
export function closeInviteQR() {
  generation++
  const dialog=active
  active=null
  if(dialog?.open)dialog.close()
  dialog?.remove()
}

export async function showInviteQR(code) {
  closeInviteQR()
  const url=inviteLink(code), ticket=generation
  if(!url||url.length>320)return false
  try {
    const {default:QR}=await import('./vendor/qrcode.js')
    if(ticket!==generation)return false // the invite may have been accepted while loading
    const local=['localhost','127.0.0.1','[::1]'].includes(new URL(url).hostname)
    const dialog=active=document.createElement('dialog')
    dialog.id='room-qr'
    dialog.className='room-qr'
    dialog.setAttribute('aria-labelledby','room-qr-title')
    dialog.setAttribute('aria-describedby','room-qr-help')
    const header=document.createElement('div')
    header.className='dialog-head'
    const title=document.createElement('h2')
    title.id='room-qr-title'
    title.textContent=tr('Invitar con QR','Invite with QR')
    const close=document.createElement('button')
    close.className='tool'
    close.type='button'
    close.textContent='×'
    close.setAttribute('aria-label',tr('Cerrar','Close'))
    close.addEventListener('click',()=>dialog.close())
    header.append(title,close)
    const help=document.createElement('p')
    help.id='room-qr-help'
    help.textContent=local?
      tr('Este enlace solo funciona en este equipo. Ábrelo en otro navegador para unirte.',
        'This link only works on this computer. Open it in another browser to join.'):
      tr('Muestra el QR solo a tu rival. Debe escanearlo y pulsar «Unirme».',
        'Show the QR code only to your opponent. They should scan it and select “Join game”.')
    const image=document.createElement('div')
    image.className='room-qr-image'
    image.append(qrImage(QR,url))
    const token=document.createElement('strong')
    token.className='room-qr-code'
    token.textContent=code
    const field=document.createElement('input')
    field.className='room-qr-link'
    field.setAttribute('aria-label',tr('Enlace de invitación','Invitation link'))
    field.readOnly=true
    field.autocomplete='off'
    field.spellcheck=false
    field.value=url
    field.addEventListener('click',()=>field.select())
    dialog.append(header,help,image,token,field)
    dialog.addEventListener('close',()=>{
      if(active===dialog)active=null
      dialog.remove()
    },{once:true})
    document.body.append(dialog)
    dialog.showModal()
    return true
  } catch {
    if(ticket===generation)closeInviteQR()
    return false
  }
}
