import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {sitesReview} from '../server/sites-review.mjs'

const ttl=900000
const room={code:'ABC234',state:'finished',color:'w',reason:'resign',result:'1-0',
  moves:['e2e4'],revision:4,createdAt:100,updatedAt:123}
const diagram=mark=>({ply:1,marks:[mark],arrows:[],line:[]})
const sql=name=>readFileSync(new URL('../drizzle/'+name+'.sql',import.meta.url),'utf8')

// Use the migration and production SQL in memory with a controlled clock.
// The adapter only converts D1 bindings and exposes statement counts.
function setup(t,legacy=false) {
  const store=new DatabaseSync(':memory:')
  t.after(()=>store.close())
  store.exec(sql('0000_chess'))
  store.exec(sql('0001_review'))
  let time=1000000
  t.mock.method(Date,'now',()=>time)
  store.prepare(`INSERT INTO chess_rooms(code,white,black,state,revision,created,updated,expires,data)
    VALUES(?, 'w', 'b', 'finished', 4, 100, 123, ?, '{}')`).run(room.code,time+20*ttl)
  if(legacy) store.prepare('INSERT INTO chess_review VALUES(?,1,?,?)')
    .run(room.code,time+ttl,JSON.stringify(diagram('b4')))
  store.exec(sql('0003_review_session'))
  const reads=[]
  const db={
    prepare(query) {
      const stmt=store.prepare(query)
      return {bind(...values){
        const args=query.includes('?1')?[Object.fromEntries(values.map((v,i)=>['?'+(i+1),v]))]:values
        return {
          first(){const row=stmt.get(...args);reads.push(row);return row},
          run(){return {meta:stmt.run(...args)}}
        }
      }}
    },
    batch:statements=>statements.map(stmt=>stmt.run())
  }
  function seat(player) {
    const messages=[]
    const api=sitesReview(db,{...room,color:player},{...room,player},data=>messages.push(data))
    return {messages,snapshot:api.snapshot,
      edit:(version,mark)=>api.edit({type:'edit',version,frame:diagram(mark)})}
  }
  return {seat,reads,advance:ms=>{time+=ms},row:()=>store.prepare('SELECT * FROM chess_review').get()}
}

test('El plazo vigente de D1 prevalece sobre el de una pestaña abierta antes de la renovación',async t=>{
  const {seat,advance,row}=setup(t)
  const a=seat('w'),late=seat('w'),b=seat('b')
  await a.snapshot(true)
  await a.edit(0,'a4')
  await late.snapshot(true)
  const original=row()
  advance(ttl-1000)
  await b.snapshot(true)
  await b.edit(1,'b4')
  const current=row()
  assert.ok(current.expires>original.expires)
  advance(2000)
  await a.snapshot(false)
  assert.deepEqual(a.messages.at(-1).frame,diagram('b4'))
  await late.edit(1,'c4')
  assert.deepEqual(late.messages.at(-2),{type:'error',error:'conflict'})
  assert.deepEqual(late.messages.at(-1).frame,diagram('b4'))
  assert.deepEqual(row(),current)
})

test('D1 impide que una pestaña caducada sobrescriba otro estudio de igual versión',async t=>{
  const {seat,advance,row}=setup(t)
  const old=seat('w')
  await old.snapshot(true)
  await old.edit(0,'a4')
  const initial=row()
  advance(ttl+1)
  const fresh=seat('b')
  await fresh.snapshot(true)
  assert.equal(fresh.messages.at(-1).sessionId,'empty')
  await fresh.edit(0,'a4')
  const replacement=row()
  assert.equal(replacement.version,initial.version)
  assert.equal(replacement.frame,initial.frame)
  assert.notEqual(replacement.session_id,initial.session_id)
  await assert.rejects(old.edit(1,'c4'),{status:404})
  assert.equal(old.messages.at(-1).error,'conflict')
  await assert.rejects(old.snapshot(false),{status:404})
  assert.deepEqual(row(),replacement)
})

test('Las consultas sin cambios solo leen una fila sin trasladar el diagrama ni renovar la sesión',async t=>{
  const {seat,advance,row,reads}=setup(t)
  const a=seat('w')
  await a.snapshot(true)
  await a.snapshot(false,true)
  assert.equal(row(),undefined)
  assert.equal(a.messages.at(-1),'u')
  await a.edit(0,'a4')
  const initial=row()
  advance(ttl-1)
  const before=reads.length
  await a.snapshot(false,true)
  assert.equal(a.messages.at(-1),'u')
  assert.equal(reads.length,before+1)
  assert.equal(reads.at(-1).frame,null)
  assert.deepEqual(row(),initial)
  advance(1)
  await assert.rejects(a.snapshot(false,true),{status:404})
})

test('La migración conserva y permite editar diagramas que ya existían',async t=>{
  const {seat,row}=setup(t,true)
  const a=seat('w')
  await a.snapshot(true)
  assert.equal(a.messages.at(-1).sessionId,'legacy')
  assert.deepEqual(a.messages.at(-1).frame,diagram('b4'))
  await a.edit(1,'d4')
  assert.equal(row().version,2)
  assert.equal(row().session_id,'legacy')
  assert.deepEqual(a.messages.at(-1).frame,diagram('d4'))
})
