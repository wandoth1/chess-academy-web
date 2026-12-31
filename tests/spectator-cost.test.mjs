import {test} from 'node:test'
import assert from 'node:assert/strict'
import {rm} from 'node:fs/promises'
import {previewSites} from '../sites-local.mjs'
import {spectatorRead} from '../server/sites-store.mjs'
import {spectatorDelay} from '../dist/spectator-poll.js'

test('Medición D1 para sesiones de 20 minutos con espectadores',{timeout:120000},async t=>{
  const {mf,db,url,artifacts,directory}=await previewSites()
  t.after(async()=>{
    await mf.dispose()
    await rm(directory,{recursive:true,force:true})
    await rm(artifacts.directory,{recursive:true,force:true})
  })
  const code='ABC234',token='a'.repeat(64),now=Date.now()
  await db.prepare(`INSERT INTO chess_rooms(code,white,black,state,revision,created,updated,expires,data)
    VALUES(?,?,?,'active',2,?,?,?,?)`).bind(code,'white','black',now,now,now+3600000,
      JSON.stringify({moves:['e2e4'],result:'*',reason:null})).run()
  await db.prepare('INSERT INTO chess_spectators(code,seat,created,issued,token_hash) VALUES(?,?,?,?,?)')
    .bind(code,'white',now,now,token).run()
  let queries=0,rows=0,writes=0
  const measured={prepare(sql) {
    return {bind(...args) {
      const statement=db.prepare(sql).bind(...args)
      return {async first() {
        const result=await statement.all()
        queries++
        rows+=result.meta.rows_read
        writes+=result.meta.rows_written
        return result.results[0]??null
      },async run() {
        const result=await statement.run()
        queries++
        rows+=result.meta.rows_read
        writes+=result.meta.rows_written
        return result
      }}
    }}
  }}
  for(const watchers of [1,5,20]) {
    queries=rows=writes=0
    let elapsed=0,polls=1,unchanged=0
    while(elapsed+spectatorDelay(unchanged)<=1200000) {
      elapsed+=spectatorDelay(unchanged)
      polls++
      unchanged++
    }
    for(let i=0;i<watchers*polls;i++) {
      const value=await spectatorRead(measured,token,now)
      assert.deepEqual(value.moves,['e2e4'])
    }
    console.log(JSON.stringify({minutes:20,watchers,requests:watchers*polls,queries,rowsRead:rows,rowsWritten:writes,perWatcher:polls}))
    assert(queries>=watchers*polls*2)
  }
})
