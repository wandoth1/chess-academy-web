import {test} from 'node:test'
import assert from 'node:assert/strict'
import {
  inviteLink,secondPlayerURL,shareInvite,copyInvite,showInviteQR,closeInviteQR
} from '../dist/room-invite.js'

const link='https://chess.example/#join=ABC234'
function globals(t,values) {
  for(const [key,value] of Object.entries(values)) {
    const previous=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{configurable:true,value})
    t.after(()=>previous?Object.defineProperty(globalThis,key,previous):delete globalThis[key])
  }
}

test('La invitación comparte solo origen y código, con dos plazas separadas en localhost',()=>{
  assert.equal(inviteLink('ABC234','https://person:key@chess.example/study?seat=secret#profile'),link)
  assert.equal(inviteLink('ABC234','http://127.0.0.1:1234/app'),'http://localhost:1234/#join=ABC234')
  assert.equal(secondPlayerURL('http://localhost:1234?a=1'),'http://127.0.0.1:1234/')
  assert.equal(secondPlayerURL('https://chess.example'),null)
  for(const origin of ['file:///game','javascript:alert(1)','broken'])assert.equal(inviteLink('ABC234',origin),null)
  for(const code of [null,['ABC234'],'ABC23I','ABC234?seat','ABC23O','ABC231','ABC234#'])assert.equal(inviteLink(code,link),null)
})

test('Compartir invoca el menú de inmediato y cancelar deja el portapapeles intacto',async t=>{
  const writes=[],shares=[]
  const nav={clipboard:{writeText:s=>writes.push(s)},share:payload=>shares.push(payload)}
  globals(t,{location:new URL('https://chess.example/?seat=secret#old'),navigator:nav})
  const promise=shareInvite('ABC234')
  assert.deepEqual(shares,[{title:'Chess Academy',text:'¿Jugamos al ajedrez?',url:link}])
  assert.equal(await promise,'shared')
  nav.share=async()=>{throw new DOMException('Dismissed','AbortError')}
  assert.equal(await shareInvite('ABC234'),'cancelled')
  assert.equal(await shareInvite('ABCIOL'),'manual')
  assert.deepEqual(writes,[])
})

test('Sin menú nativo intenta copiar solo el enlace y permite copiar manualmente si falla',async t=>{
  const writes=[]
  const nav={clipboard:{writeText:s=>writes.push(s)}}
  globals(t,{location:new URL(link),navigator:nav})
  assert.equal(await shareInvite('ABC234'),'copied')
  nav.share=()=>{throw new DOMException('Blocked','NotAllowedError')}
  assert.equal(await shareInvite('ABC234'),'copied')
  nav.canShare=()=>false
  assert.equal(await shareInvite('ABC234'),'copied')
  assert.equal(await copyInvite('ABC234'),true)
  assert.deepEqual(writes,[link,link,link,'ABC234'])
  nav.clipboard=null
  assert.equal(await shareInvite('ABC234'),'manual')
  assert.equal(await copyInvite('ABC234'),false)
})

function dom(t) {
  class Element extends EventTarget {
    constructor(name) {super();this.name=name;this.children=[];this.attrs={}}
    append(...nodes) {for(const node of nodes) {this.children.push(node);node.parent=this}}
    setAttribute(key,value) {this.attrs[key]=value}
    showModal() {this.open=true}
    close() {this.open=false;this.dispatchEvent(new Event('close'))}
    remove() {if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this)}
  }
  const body=new Element('body')
  const location=new URL('https://chess.example/?seat=secret#private')
  const document={body,createElement:name=>new Element(name),createElementNS:(_,name)=>new Element(name)}
  const requests=[]
  globals(t,{document,location,fetch:(...args)=>{requests.push(args);throw Error('Network disabled')}})
  t.after(()=>{closeInviteQR();assert.deepEqual(requests,[])})
  return {body,location}
}

// Independently read the rendered SVG, not the encoder's data. Only clean
// symbols in byte mode, level M, versions 2 to 5 are needed for these fixtures.
function decode(svg) {
  const [background,path]=svg.children
  assert.equal(background.attrs.fill,'white')
  assert.equal(path.attrs.fill,'black')
  const size=Number(svg.attrs.viewBox.split(' ')[2])-8
  const version=(size-17)/4
  assert.ok([2,3,4,5].includes(version))
  const pixels=Array.from({length:size},()=>Array(size).fill(0))
  for(const run of path.attrs.d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\3z/g)) {
    const [x,y,n]=run.slice(1).map(Number)
    assert.ok(x>=4&&y>=4&&x+n<=size+4&&y<size+4)
    pixels[y-4].fill(1,x-4,x-4+n)
  }
  assert.equal(pixels[3][3],1)
  assert.equal(pixels[3][1],0)
  const format=[0,1,2,3,4,5,7,8].map(y=>pixels[y][8]).concat([7,5,4,3,2,1,0].map(x=>pixels[8][x]))
  const mask=[0x5412,0x5125,0x5e7c,0x5b4b,0x45f9,0x40ce,0x4f97,0x4aa0].indexOf(parseInt(format.reverse().join(''),2))
  assert.notEqual(mask,-1)
  const bits=[]
  let up=true
  for(let col=size-1;col>0;col-=2) {
    if(col===6)col--
    for(let i=0;i<size;i++) {
      const y=up?size-1-i:i
      for(const x of [col,col-1]) {
        if(x===6||y===6||(x<9&&y<9)||(x>=size-8&&y<9)||(x<9&&y>=size-8))continue
        if(Math.max(Math.abs(size-7-x),Math.abs(size-7-y))<=2)continue
        const masks=[(x+y)%2,y%2,x%3,(x+y)%3,(Math.floor(y/2)+Math.floor(x/3))%2,
          x*y%2+x*y%3,(x*y%2+x*y%3)%2,((x+y)%2+x*y%3)%2]
        bits.push(pixels[y][x]^(masks[mask]===0?1:0))
      }
    }
    up=!up
  }
  // Versions 4 and 5 interleave two blocks of 32 and 43 data bytes each.
  const words=({4:32,5:43})[version]
  const data=words?[]:bits
  if(words)for(let block=0;block<2;block++) {
    for(let i=block;i<2*words;i+=2)data.push(...bits.slice(i*8,(i+1)*8))
  }
  const read=n=>parseInt(data.splice(0,n).join(''),2)
  assert.equal(read(4),4)
  return String.fromCharCode(...Array.from({length:read(8)},()=>read(8)))
}

test('El QR abre un diálogo local y codifica el enlace copiable con margen y sin datos privados',async t=>{
  const {body,location}=dom(t)
  for(const origin of ['https://a.org','https://chess.example','https://my-chess-academy.example.org',
    'https://a-longer-address-for-a-private-chess-academy.example.org','http://localhost:4460']) {
    location.href=origin+'/study?seat=secret#private'
    assert.equal(await showInviteQR('ABC234'),true)
    assert.equal(body.children.length,1)
    const dialog=body.children[0]
    assert.equal(dialog.open,true)
    const [header,help,image,token,field]=dialog.children
    assert.equal(token.textContent,'ABC234')
    assert.equal(field.readOnly,true)
    assert.equal(field.value,inviteLink('ABC234',origin))
    assert.equal(decode(image.children[0]),field.value)
    if(origin.includes('localhost'))assert.match(help.textContent,/solo funciona en este equipo/)
    header.children[1].dispatchEvent(new Event('click'))
    assert.equal(body.children.length,0)
  }
})

test('Cerrar o reemplazar una invitación invalida el QR aunque se esté cargando',async t=>{
  const {body}=dom(t)
  const pending=showInviteQR('ABC234')
  closeInviteQR()
  assert.equal(await pending,false)
  assert.equal(body.children.length,0)
  const first=showInviteQR('ABC234')
  const second=showInviteQR('DEF567')
  assert.deepEqual(await Promise.all([first,second]),[false,true])
  assert.equal(body.children.length,1)
  assert.equal(body.children[0].children.at(-1).value,inviteLink('DEF567'))
  closeInviteQR()
  assert.equal(await showInviteQR('ABC234!'),false)
  assert.equal(body.children.length,0)
})
