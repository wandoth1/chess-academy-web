import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {mkdir,mkdtemp,readFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {openRooms,RequestError} from '../server/rooms.mjs'
import {academy} from '../dist/academy.js'
import {lessons} from '../dist/lessons.js'
import {fresh} from '../dist/profile.js'
import {browserRooms,roomSession} from '../dist/rooms.js'
import {invitationURL,roomControls,roomPanel} from '../dist/rooms-view.js'

const output=fileURLToPath(new URL('../outputs/',import.meta.url))
const puzzles=JSON.parse(await readFile(new URL('../dist/puzzles.json',import.meta.url)))
const identity=()=>randomBytes(32).toString('hex')
const helpers={icon:()=>'',esc:String,linkButton:()=>'',liveNotice:()=>''}
const options={timeout:45000}

// Keep the real form handlers, academy, room controller, browserRooms and
// SQLite. Connect fetch directly to the store. A synchronous SQLite commit
// in this process can otherwise delay delivery of its own loopback response
// past the browser timeout. room-guard and multiplayer-server exercise TCP.
function transport(store,origin) {
  return async(path,init)=>{
    const request=new Request(origin+path,init)
    const player=request.headers.get('X-Player')
    assert.match(player,/^[a-f0-9]{64}$/)
    const route=/^\/api\/rooms(?:\/([A-HJ-NP-Z2-9]{6})(?:\/(join|move))?)?$/.exec(path)
    assert(route,'unknown invitation endpoint '+path)
    const [,code,op]=route
    const action=op??(code?'read':request.method==='GET'?'list':'create')
    const read=action==='read'||action==='list'
    assert.equal(request.method,read?'GET':'POST')
    const body=read?undefined:await request.json()
    request.signal.throwIfAborted()
    try {
      return Response.json(store.request(player,action,code,body))
    } catch(error) {
      if(!(error instanceof RequestError)) throw error
      return Response.json({error:error.message},{status:error.status})
    }
  }
}

async function setup(t) {
  await mkdir(output,{recursive:true})
  const directory=await mkdtemp(join(output,'invitation-flow-'))
  const store=openRooms(directory)
  const apps=[]
  t.after(async()=>{
    for(const app of apps) app.dispose()
    store.close()
    await rm(directory,{recursive:true,force:true})
  })
  const origin='http://127.0.0.1:8081'
  t.mock.method(globalThis,'fetch',transport(store,origin))
  class SeatForm {
    constructor(form){this.seat=form.seat}
    get(key){assert.equal(key,'seat');return this.seat}
  }
  for(const [name,value] of Object.entries({
    location:new URL(origin+'/?private=1#resume-play'),document:{hidden:false},FormData:SeatForm
  })) {
    const prior=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{value,configurable:true})
    t.after(()=>prior?Object.defineProperty(globalThis,name,prior):delete globalThis[name])
  }

  return function player(id=identity(),invite) {
    const calls=[],profile=fresh()
    profile.match={color:'b',level:3,moves:['d2d4','d7d5','c2c4'],claimed:false,helped:false}
    const saved=structuredClone(profile.match)
    const field=Object.assign(new EventTarget(),{value:'',setCustomValidity(){},setSelectionRange(){},
      reportValidity(){this.reported=true}})
    const own={},button={},nodes={'#room-code':field,'#room-own':own,'#room-join button':button,
      '.room-list':{contains:()=>false,setAttribute(){}},'.room-alert':{scrollIntoView(){}}}
    const modal={dataset:{},querySelector:key=>nodes[key],querySelectorAll:()=>[],close(){this.open=false}}
    let s,send,last,lastMove,searches=0
    const ready=Promise.withResolvers()
    const ui=roomControls({...helpers,modal,read:()=>s,send:(...args)=>last=send(...args),
      showDialog(key){modal.open=true;modal.dataset.dialog=key;field.value=''}})
    const app=academy({lessons,puzzles,profile,initialMode:'play',
      engine:{search(){searches++;throw Error('unexpected engine search')}},
      createRooms(changed) {
        // The test drives refresh explicitly. A silent subscription prevents
        // unrelated clock-driven polls, with no send method to bypass fetch.
        const session=roomSession((path,body,signal)=>{
          calls.push({path,body})
          return browserRooms(path,body,signal,async()=>id)
        },changed,{invite,subscribe:()=>()=>{}})
        // Academy dispatches a drag without returning the move promise.
        // Wait for that exact action instead of the next non-busy render.
        const action=session.action
        session.action=(name,value)=>{
          const result=action(name,value)
          if(name==='move') lastMove=result
          return result
        }
        return session
      },
      render(state,dispatch){
        s=state
        send=dispatch
        ui.render()
        if(!s.rooms.busy) ready.resolve()
      }})
    apps.push(app)
    const fen=s.fen
    return {
      get s(){return s},calls,field,own,button,ready:ready.promise,
      posts:()=>calls.filter(c=>c.body!==undefined),
      panel:()=>roomPanel(s,'',null,helpers),
      click:action=>ui.click({dataset:{action}}),
      create:seat=>ui.submit({id:'room-create',seat}),
      join(){
        last=undefined
        ui.submit({id:'room-join',elements:{namedItem:()=>field}})
        return last
      },
      async move(from,to){
        const {code,revision,moves}=s.rooms.current
        const locked=s.board.locked
        lastMove=undefined
        send('drag',{from,to,version:s.version})
        if(locked) {
          assert.equal(lastMove,undefined)
          return
        }
        assert(lastMove,'move action missing for '+from+to)
        await lastMove
        assert.equal(s.rooms.error,null)
        assert.equal(s.rooms.busy,false)
        assert.deepEqual(calls.at(-1),{path:'/'+code+'/move',body:{revision,uci:from+to}})
        assert.deepEqual(s.rooms.current.moves,[...moves,from+to])
        assert.equal(s.rooms.current.revision,revision+1)
      },
      training(){
        assert.equal(s.rooms.current,null)
        assert.equal(s.rooms.open,false)
        assert.equal(s.fen,fen)
        assert.equal(s.play.color,'b')
        assert.deepEqual(s.play.history,['d4','d5','c4'])
        assert.deepEqual(profile.match,saved)
        assert.equal(searches,0)
      }
    }
  }
}

for(const seat of ['w','b','random']) {
  test('Invitación con color '+seat+': consentimiento, plazas opuestas y vuelta al entrenamiento',options,async t=>{
    const player=await setup(t)
    const owner=identity(),host=player(owner)
    await host.click('roomsOpen')
    await host.create(seat)
    const {code,color,state}=host.s.rooms.current
    assert.equal(state,'waiting')
    assert.match(color,/^[wb]$/)
    if(seat!=='random') assert.equal(color,seat)
    assert.deepEqual(host.posts(),[{path:'',body:{color:seat}}])
    assert(host.s.board.locked)
    const waiting=host.panel()
    const link=waiting.match(/<input[^>]*class="room-copy-link"[^>]*value="([^"]+)"/)?.[1]
    assert.equal(link,invitationURL(code))
    assert.match(waiting,color==='w'?/Jugarás con blancas.*Tu rival jugará con negras/s:
      /Jugarás con negras.*Tu rival jugará con blancas/s)
    assert.match(waiting,/data-action="roomsShare"/)
    assert.match(waiting,/data-action="roomsCopyLink"/)
    assert.match(waiting,/data-action="roomsQR"/)
    assert.match(waiting,/data-ui="roomCopy"/)
    assert(waiting.indexOf('room-copy-link') < waiting.indexOf('roomCopy'))
    assert.doesNotMatch(waiting,/private=1|resume-play/)
    const invite=new URL(link).hash.slice('#join='.length)
    assert.equal(invite,code)

    // Same browser, second tab. The authenticated list must identify our own
    // seat. Submitting must read the room, never post a join or change revision.
    const again=player(owner,invite)
    await again.ready
    assert.equal(again.s.rooms.ownInvite.color,color)
    assert.match(again.own.textContent,/invitación es tuya/i)
    assert.match(again.button.textContent,/Abrir sala/i)
    await again.join()
    assert.deepEqual(again.posts(),[])
    assert.deepEqual(again.s.rooms.current,host.s.rooms.current)
    await again.click('roomsLeave')
    again.training()

    const guest=player(identity(),invite)
    await guest.ready
    assert(guest.s.rooms.open)
    assert.equal(guest.field.value,code)
    assert.equal(guest.s.rooms.current,null)
    assert.equal(guest.s.rooms.ownInvite,null)
    assert.match(guest.button.textContent,/Unirme/i)
    assert.match(guest.own.textContent,/Unirme.*plaza.*libre/i)
    await guest.click('roomsRefresh')
    assert.deepEqual(guest.posts(),[])
    assert.equal(guest.field.value,code)
    const joining=guest.join()
    guest.join() // A double submit must reserve exactly one seat.
    await joining
    assert.deepEqual(guest.posts(),[{path:'/'+code+'/join',body:{}}])
    await host.click('roomsRefresh')
    const [white,black]=color==='w'?[host,guest]:[guest,host]
    for(const [participant,side] of [[white,'w'],[black,'b']]) {
      assert.equal(participant.s.rooms.current.state,'active')
      assert.equal(participant.s.rooms.current.code,code)
      assert.equal(participant.s.play.color,side)
      assert.equal(participant.s.board.flipped,side==='b')
      assert.equal(participant.s.board.locked,side==='b')
      assert.doesNotMatch(participant.panel(),/roomsCopyLink|roomsShare|roomsQR|#join=/)
    }
    assert.equal(white.s.fen,black.s.fen)
    await black.move('e2','e4')
    assert(!black.posts().some(c=>c.path.endsWith('/move')))
    await white.move('e2','e4')
    await black.click('roomsRefresh')
    assert.deepEqual(black.s.rooms.current.moves,['e2e4'])
    assert(!black.s.board.locked && white.s.board.locked)
    await black.move('c7','c5')
    await white.click('roomsRefresh')
    assert.deepEqual(white.s.play.history,['e4','c5'])
    assert.equal(black.s.fen,white.s.fen)
    assert(black.s.board.locked && !white.s.board.locked)
    for(const participant of [host,guest]) {
      await participant.click('roomsLeave')
      participant.training()
    }
  })
}

test('Cerrar la invitación no reserva plaza. El código manual sirve aunque otra persona tenga abierto el enlace',
  options,async t=>{
    const player=await setup(t)
    const host=player()
    await host.click('roomsOpen')
    await host.create('b')
    const {code}=host.s.rooms.current
    const id=identity(),guest=player(id,code),late=player(identity(),code)
    await Promise.all([guest.ready,late.ready])
    await guest.click('roomsClose')
    guest.training()
    assert.deepEqual(guest.posts(),[])
    assert.deepEqual(late.posts(),[])
    await host.click('roomsRefresh')
    assert.equal(host.s.rooms.current.state,'waiting')

    await guest.click('roomsOpen')
    assert.equal(guest.s.rooms.invite,null)
    assert.equal(guest.field.value,'')
    guest.field.value='IO01AA'
    await guest.join()
    assert(guest.field.reported)
    assert.deepEqual(guest.posts(),[])
    guest.field.value=(' '+code.slice(0,3)+' – '+code.slice(3)+' ').toLowerCase()
    await guest.join()
    assert.deepEqual(guest.posts(),[{path:'/'+code+'/join',body:{}}])
    assert.equal(guest.s.play.color,'w')
    await guest.move('d2','d4')
    await host.click('roomsRefresh')
    assert.deepEqual(host.s.play.history,['d4'])

    // A delayed submit gets a full-room error. The link still belongs to
    // the two seated browsers, both of which may reopen it with a read.
    await late.join()
    assert.equal(late.s.rooms.current,null)
    assert(late.s.rooms.open)
    assert.match(late.s.rooms.error,/dos jugadores/i)
    await late.click('roomsClose')
    late.training()
    const returning=player(id,code)
    await returning.ready
    assert.equal(returning.s.rooms.ownInvite.state,'active')
    assert.match(returning.button.textContent,/Reanudar/i)
    await returning.join()
    assert.deepEqual(returning.posts(),[])
    assert.equal(returning.s.play.color,'w')
    assert.equal(returning.s.fen,host.s.fen)
    for(const participant of [host,guest,returning]) {
      await participant.click('roomsLeave')
      participant.training()
    }
  })
