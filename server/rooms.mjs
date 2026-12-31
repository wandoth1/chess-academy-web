import {createHash,randomInt} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {publicRoom,roomGame} from '../dist/room-game.js'
import {RequestError,alphabet,checkpoint,colorOf,day,flag,newClock,observe,play,validate,view} from './room-rules.mjs'
import {flagMargin,validClock} from '../dist/clock.js'
export {RequestError,normalizeCode,expiry} from './room-rules.mjs'

export const newCode=()=>Array.from({length:6},()=>alphabet[randomInt(alphabet.length)]).join('')
const initial=checkpoint(roomGame({color:'w'}))
const batchSize=16

// The original move log remains authoritative. The checksum binds a derived
// position to the exact room, committed revision, outcome and serialized history.
// It detects storage damage or stale checkpoints, not malicious DB administrators.
function seal(room,history,encoded) {
  const {code,revision,state,reason,result}=room
  return createHash('sha256').update(JSON.stringify([code,revision,state,reason,result,history,encoded])).digest('hex')
}

function decode(row,repairs) {
  try {
    const {code,state,revision,reason,result,white,black,createdAt,updatedAt,offer,lastOfferPly,
      moves:history,checkpoint:encoded,checkpointHash}=row
    const single=state==='waiting'||state==='cancelled'
    if(!/^[A-HJ-NP-Z2-9]{6}$/.test(code) || revision<1 ||
        Number(!!white)+Number(!!black)!==(single?1:2) ||
        (createdAt!==null && createdAt>updatedAt) ||
        [row.whiteAckAt,row.blackAckAt].some(at=>at!==null &&
          (state!=='finished'||!Number.isSafeInteger(at)||at<updatedAt)) ||
        history.length>200_000) throw Error()
    row.moves=JSON.parse(history)
    // Older rooms have no clock. A damaged one is never guessed.
    if(typeof row.clock==='string') {
      row.clock=JSON.parse(row.clock)
      if(!validClock(row.clock)) throw Error()
    }
    if((lastOfferPly!==null && (state!=='active'||lastOfferPly!==row.moves.length)) ||
       (offer!==null && lastOfferPly===null)) throw Error()
    const info=publicRoom(view(row,white??black))
    if(encoded && encoded.length<=32_768 && checkpointHash===seal(row,history,encoded)) {
      const position=JSON.parse(encoded)
      const parts=position.fen.split(' ')
      if(position.keys.length===Number(parts[4])+1 && position.keys.at(-1)===parts.slice(0,4).join(' ') &&
         parts[1]===(row.moves.length%2?'b':'w') && Number(parts[5])===1+Math.floor(row.moves.length/2))
        return position
    }

    // Migrate old games lazily. Never repair an invalid history by trusting a
    // stored FEN. Only a complete legal replay may replace a missing/bad copy.
    const game=roomGame(info)
    if(game.result!==result || game.reason!==reason) throw Error()
    const position=checkpoint(game)
    if(repairs) {
      const fresh=JSON.stringify(position)
      repairs.push([fresh,seal(row,history,fresh),code,revision,history,state,reason,result])
    }
    return position
  } catch {
    throw new RequestError(500,'corrupt_room')
  }
}

function transaction(db,work) {
  // Lock before inspecting the schema, seats or revision. A second process
  // opening or playing in the same file must observe the committed change.
  db.exec('BEGIN IMMEDIATE')
  try {
    const reply=work()
    db.exec('COMMIT')
    return reply
  } catch(error) {
    db.exec('ROLLBACK')
    throw error
  }
}

function migrate(db) {
  db.exec(`
    PRAGMA busy_timeout=150;
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
  `)
  transaction(db,()=>{
    const version=db.prepare('PRAGMA user_version').get().user_version
    if(version>2) throw Error('This room database needs a newer server.')
    db.exec(`
      CREATE TABLE IF NOT EXISTS rooms(
        code TEXT PRIMARY KEY, white TEXT, black TEXT,
        state TEXT NOT NULL CHECK(state IN ('waiting','active','finished','cancelled')),
        revision INTEGER NOT NULL, moves TEXT NOT NULL, result TEXT NOT NULL,
        reason TEXT, updatedAt INTEGER NOT NULL,
        CHECK(white IS NOT NULL OR black IS NOT NULL),
        CHECK(white <> black)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS white_rooms ON rooms(white,state);
      CREATE INDEX IF NOT EXISTS black_rooms ON rooms(black,state);
    `)
    // Old finishes have no proof of receipt, so both seats start unacknowledged.
    const columns=new Set(db.prepare('PRAGMA table_xinfo(rooms)').all().map(row=>row.name))
    if(!columns.has('whiteAckAt')) db.exec('ALTER TABLE rooms ADD COLUMN whiteAckAt INTEGER')
    if(!columns.has('blackAckAt')) db.exec('ALTER TABLE rooms ADD COLUMN blackAckAt INTEGER')
    // updatedAt on an old game is its last activity, not its creation time.
    if(!columns.has('createdAt')) db.exec('ALTER TABLE rooms ADD COLUMN createdAt INTEGER')
    if(!columns.has('offer')) db.exec('ALTER TABLE rooms ADD COLUMN offer TEXT')
    if(!columns.has('lastOfferPly')) db.exec('ALTER TABLE rooms ADD COLUMN lastOfferPly INTEGER')
    if(!columns.has('checkpoint')) db.exec('ALTER TABLE rooms ADD COLUMN checkpoint TEXT')
    if(!columns.has('checkpointHash')) db.exec('ALTER TABLE rooms ADD COLUMN checkpointHash TEXT')
    if(!columns.has('clock')) db.exec('ALTER TABLE rooms ADD COLUMN clock TEXT')
    // The original schema had no expiry or local library. Give both players
    // a chance to retrieve a dormant game before the first cleanup. Never
    // reopen play, award a win, or extend lifetimes on later restarts.
    if(version===0 && !columns.has('expiresAt')) {
      const now=Date.now()
      db.prepare(`UPDATE rooms SET state='finished',reason='inactive',revision=revision+1,updatedAt=?
        WHERE state='active' AND result='*' AND reason IS NULL AND updatedAt<=?`).run(now,now-90*day)
    }
    // An indexed generated column also covers existing rows without a rewrite.
    // Once finished, updatedAt stays at the end of the game, including on ACK.
    if(!columns.has('expiresAt')) db.exec(`
      ALTER TABLE rooms ADD COLUMN expiresAt INTEGER AS (
        CASE
          WHEN state='cancelled' THEN updatedAt+${day/24}
          WHEN state='waiting' THEN updatedAt+${day}
          WHEN state='finished' AND whiteAckAt IS NOT NULL AND blackAckAt IS NOT NULL THEN
            min(updatedAt+${90*day},max(updatedAt+${7*day},max(whiteAckAt,blackAckAt)+${day}))
          ELSE updatedAt+${90*day}
        END
      ) VIRTUAL
    `)
    db.exec('CREATE INDEX IF NOT EXISTS rooms_expiry ON rooms(expiresAt)')
    if(version<2) db.exec('PRAGMA user_version=2')
  })
}

function scheduleCleanup(db) {
  const remove=db.prepare(`DELETE FROM rooms WHERE rowid IN (
    SELECT rowid FROM rooms WHERE expiresAt<=? ORDER BY expiresAt LIMIT ${batchSize}
  )`)
  let pending
  function prune() {
    pending=undefined
    try {
      // Yield between short transactions so a large backlog does not block play.
      if(remove.run(Date.now()).changes===batchSize) pending=setImmediate(prune).unref()
    } catch {
      // Reads enforce the same deadline even during temporary storage errors.
      process.emitWarning('Could not clean up expired rooms. Will retry at the next scheduled cleanup.')
    }
  }
  prune()
  const timer=setInterval(()=>{if(!pending) prune()},day).unref()
  return ()=>{
    clearInterval(timer)
    if(pending) clearImmediate(pending)
  }
}

export function openRooms(directory) {
  mkdirSync(directory,{recursive:true,mode:0o700})
  const db=new DatabaseSync(join(directory,'rooms.sqlite'))
  try {
    migrate(db)
    return store(db)
  } catch(error) {
    db.close()
    throw databaseError(error)
  }
}

function databaseError(error) {
  // The low byte contains the primary SQLite result, even for extended codes.
  return [5,6].includes(error.errcode&255)?new RequestError(503,'busy'):error
}

function store(db) {
  const dataVersion=db.prepare('PRAGMA data_version')
  const exists=db.prepare('SELECT 1 FROM rooms WHERE code=?')
  // SQLite can hold integers larger than Number.MAX_SAFE_INTEGER. Return
  // those as doubles for per-row rejection instead of aborting list.all().
  const fields=`code,white,black,state,moves,result,reason,offer,checkpoint,checkpointHash,clock,
    CAST(lastOfferPly AS REAL) AS lastOfferPly,
    CAST(revision AS REAL) AS revision,CAST(updatedAt AS REAL) AS updatedAt,
    CAST(createdAt AS REAL) AS createdAt,CAST(whiteAckAt AS REAL) AS whiteAckAt,
    CAST(blackAckAt AS REAL) AS blackAckAt`
  const select=db.prepare(`SELECT ${fields} FROM rooms WHERE code=? AND expiresAt>?`)
  const occupied=db.prepare(`SELECT ${fields} FROM rooms WHERE (white=? OR black=?)
    AND state IN ('waiting','active') AND expiresAt>?`)
  // One snapshot avoids losing a room between separate active and pending runs.
  const list=db.prepare(`SELECT ${fields} FROM rooms WHERE expiresAt>? AND state<>'cancelled' AND
    ((white=? AND (state<>'finished' OR whiteAckAt IS NULL)) OR
     (black=? AND (state<>'finished' OR blackAckAt IS NULL)))
    ORDER BY updatedAt DESC,code`)
  const insert=db.prepare(`INSERT INTO rooms(code,white,black,state,revision,moves,result,reason,
    updatedAt,createdAt,checkpoint,checkpointHash,clock) VALUES(?,?,?,'waiting',1,'[]','*',NULL,?,?,?,?,?)`)
  const update=db.prepare(`UPDATE rooms SET white=?,black=?,state=?,revision=?,
    moves=?,result=?,reason=?,updatedAt=?,offer=?,lastOfferPly=?,checkpoint=?,checkpointHash=?,clock=?
    WHERE code=? AND revision=?`)
  const repair=db.prepare(`UPDATE rooms SET checkpoint=?,checkpointHash=?
    WHERE code=? AND revision=? AND moves=? AND state=? AND reason IS ? AND result=?`)
  const ack={
    w:db.prepare('UPDATE rooms SET whiteAckAt=? WHERE code=? AND whiteAckAt IS NULL'),
    b:db.prepare('UPDATE rooms SET blackAckAt=? WHERE code=? AND blackAckAt IS NULL')
  }
  const stopCleanup=scheduleCleanup(db)
  let closed=false

  function read(code,now) {
    const row=select.get(code,now)
    if(!row) throw new RequestError(404,'not_found')
    return row
  }
  function persist(repairs) {
    if(!repairs.length) return
    try {
      // Only derived data changes here. A concurrent move causes the guard to
      // fail and already has its own new checkpoint. Reads never renew expiry.
      transaction(db,()=>{for(const args of repairs) repair.run(...args)})
    } catch(error) {
      if(databaseError(error).message!=='busy') throw error
      // Valid history can still be served. The next reader will retry repair.
    }
  }
  function capacity(player,now,inviting) {
    const rows=occupied.all(player,player,now)
    if(rows.length<20 && (!inviting || rows.filter(r=>r.state==='waiting').length<5)) return
    let total=0,waiting=0
    for(const row of rows) {
      try {decode(row)}
      catch(error) {
        if(error instanceof RequestError && error.message==='corrupt_room') continue
        throw error
      }
      total++
      if(row.state==='waiting') waiting++
    }
    if(total>=20 || (inviting && waiting>=5)) throw new RequestError(409,'room_limit')
  }
  const clockText=room=>room.clock?JSON.stringify(room.clock):null
  // Call inside a transaction. Room and position already carry any change.
  function save(room,position,previous) {
    const history=JSON.stringify(room.moves),encoded=JSON.stringify(position)
    const saved=update.run(room.white,room.black,room.state,room.revision,history,room.result,room.reason,
      room.updatedAt,room.offer,room.lastOfferPly,encoded,seal(room,history,encoded),clockText(room),
      room.code,previous)
    if(!saved.changes) throw new RequestError(409,'stale')
  }
  // Reading is how this server learns that a flag fell or a move arrived.
  function settle(room,position,player,now,listing) {
    const previous=room.revision
    const event=listing?flag(room,position,now,flagMargin)&&'flag':observe(room,position,player,now)
    if(!event) return
    if(event!=='early') room.revision++
    save(room,position,previous)
  }
  function write(player,action,code,body,clocks) {
    const now=Date.now()
    if(action==='create') {
      capacity(player,now,true)
      do {code=newCode()} while(exists.get(code))
      const white=body.color==='random'?randomInt(2)===0:body.color==='w'
      const row={code,revision:1,state:'waiting',result:'*',reason:null}
      const encoded=JSON.stringify(initial)
      const clock=body.clock?newClock(body.clock):undefined
      insert.run(code,white?player:null,white?null:player,now,now,encoded,seal(row,'[]',encoded),clockText({clock}))
      return view({...read(code,now),moves:[],clock},player,now)
    }
    const room=read(code,now)
    if(action!=='join' && !colorOf(room,player)) throw new RequestError(403,'forbidden')
    let position=decode(room)
    if(action!=='join' && action!=='ack' && flag(room,position,now)) {
      const previous=room.revision++
      save(room,position,previous)
      return view(room,player,now)
    }
    if(action==='ack') {
      const current=view(room,player,now)
      if(body.revision!==room.revision) throw new RequestError(409,'stale')
      if(room.state!=='finished') throw new RequestError(409,'state')
      // A repeated ACK, including after a lost response, never extends expiry.
      ack[current.color].run(Math.max(now,room.updatedAt),code)
      return current
    }
    if(action==='join') {
      // Reopening one's own link never claims the second seat or advances play.
      if(colorOf(room,player)) return view(room,player,now)
      if(room.state!=='waiting') throw new RequestError(409,room.state==='active'?'full':room.state)
      if(room.clock && !clocks) throw new RequestError(409,'clock')
      capacity(player,now,false)
      room[room.white?'black':'white']=player
      room.state='active'
    } else position=play(room,player,action,body,position,now)
    if(action!=='offer' && action!=='decline') room.updatedAt=Math.max(now,room.updatedAt+1)
    const previous=room.revision++
    save(room,position,previous)
    return view(room,player,now)
  }

  function request(player,action,code,body,{clocks}={}) {
    if(typeof player!=='string' || !player) throw new RequestError(403,'forbidden')
    if(action==='list') {
      const rooms=[],pending=[],repairs=[]
      let skipped=0
      for(const row of list.all(Date.now(),player,player)) {
        try {
          const position=decode(row,repairs)
          if(row.clock && row.state==='active') {
            // Re-read under the write lock. Listing never delivers a position.
            const fresh=transaction(db,()=>{
              const current=read(row.code,Date.now())
              settle(current,decode(current),player,Date.now(),true)
              return current
            })
            rooms.push(...fresh.state==='active'?[view(fresh,player)]:[])
            pending.push(...fresh.state==='finished'?[view(fresh,player)]:[])
            continue
          }
        } catch(error) {
          if(!(error instanceof RequestError) || error.message!=='corrupt_room') throw error
          skipped++
          continue
        }
        const target=row.state==='finished'?pending:rooms
        target.push(view(row,player))
      }
      persist(repairs)
      return {rooms,...(pending.length?{pending}:{}),...(skipped?{skipped}:{})}
    }
    if(action==='read') {
      const room=read(code,Date.now())
      if(!colorOf(room,player)) throw new RequestError(403,'forbidden')
      const repairs=[]
      decode(room,repairs)
      persist(repairs)
      if(!room.clock || room.state!=='active') return view(room,player)
      return transaction(db,()=>{
        const now=Date.now(),current=read(code,now)
        settle(current,decode(current),player,now)
        return view(current,player,now)
      })
    }
    validate(action,body)
    return transaction(db,()=>write(player,action,code,body,clocks))
  }

  return {
    // SQLite changes this value only for commits from another connection.
    // Compare successive samples from this same open handle.
    externalVersion() {return dataVersion.get().data_version},
    close() {
      if(closed) return
      closed=true
      stopCleanup()
      db.close()
    },
    request(player,action,code,body,options) {
      try {return request(player,action,code,body,options)}
      catch(error) {throw databaseError(error)}
    }
  }
}
