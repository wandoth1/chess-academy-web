// Sites has D1, but no per-game Durable Object. A conditional SQL write is
// the serialization point, even when each player reaches a different Worker.
import {alphabet,checkpoint,clockView,colorOf,expiry,flag,flagTime,newClock,observe,play,RequestError,view,turnOf} from './room-rules.mjs'
import {flagMargin,validClock} from '../dist/clock.js'
import {createBoard} from '../dist/game.js'

export const dailyLimit=500
export const spectatorDailyLimit=5000
export const spectatorSettle=10_000
// One classroom can share an access point. Only successful invitations
// consume these allowances. Joining, finishing and reviewing stay available.
export const invitationLimits=Object.freeze({network:80,player:12})
const quota=(key,cap)=>`coalesce((SELECT created FROM chess_invites WHERE utc=?4 AND bucket=${key}),0)<${cap}`
const localAllowance=quota('?6',invitationLimits.network)+' AND '+quota('?7',invitationLimits.player)
const randomCode=()=>Array.from(crypto.getRandomValues(new Uint8Array(6)),n=>alphabet[n&31]).join('')
const fail=(status,reason)=>{throw new RequestError(status,reason)}
const missing=()=>fail(404,'not_found')
const pending=`expires > ?2 AND state != 'cancelled' AND
  ((white=?1 AND white_ack IS NULL) OR (black=?1 AND black_ack IS NULL))`
const fits=`(SELECT count(*)<32 AND coalesce(sum(state!='finished'),0)<20
  AND (?3=0 OR coalesce(sum(state='waiting'),0)<5)
  FROM chess_rooms WHERE ${pending})`
const available='coalesce((SELECT created FROM chess_daily WHERE utc=?4),0) < ?5'
const payload=room=>JSON.stringify({moves:room.moves,position:room.position,result:room.result,
  reason:room.reason,offer:room.offer,lastOfferPly:room.lastOfferPly,clock:room.clock})

function unpack(row) {
  let data
  try {data=JSON.parse(row.data)} catch {}
  // Rooms created before clocks have none. A damaged one is never guessed.
  if(!data || !Array.isArray(data.moves) || data.clock!==undefined && !validClock(data.clock))
    fail(500,'corrupt_room')
  return {...data,code:row.code,white:row.white,black:row.black,state:row.state,
    revision:row.revision,createdAt:row.created,updatedAt:row.updated,
    whiteAckAt:row.white_ack,blackAckAt:row.black_ack}
}

// Count events in the same transaction, never on a failed compare-and-swap.
// No user IDs, addresses, tokens or games are placed in these aggregates.
async function commit(db,stmt,date,event,buckets=[]) {
  if(!event) return (await stmt.run()).meta.changes===1
  const tally=db.prepare(`INSERT INTO chess_daily (utc,${event}) SELECT ?,1 WHERE changes()=1
    ON CONFLICT(utc) DO UPDATE SET ${event}=${event}+1`).bind(date)
  // Each successful increment changes exactly one row. A failed room
  // insertion thus skips all three counters in the same transaction.
  const counts=buckets.map(key=>db.prepare(`INSERT INTO chess_invites (utc,bucket,created)
    SELECT ?,?,1 WHERE changes()=1 ON CONFLICT(utc,bucket) DO UPDATE SET created=created+1`).bind(date,key))
  const [write]=await db.batch([stmt,tally,...counts])
  return write.meta.changes===1
}

export async function admission(db,bucket,now) {
  const minute=Math.floor(now/60000)
  const row=await db.prepare(`INSERT INTO chess_admission VALUES(?,?,1)
    ON CONFLICT(minute,bucket) DO UPDATE SET attempts=attempts+1 WHERE attempts<120
    RETURNING attempts`).bind(minute,bucket).first()
  if(!row) fail(429,'rate_limit')
  if(row.attempts===1) await db.prepare(`DELETE FROM chess_admission WHERE (minute,bucket) IN
    (SELECT minute,bucket FROM chess_admission WHERE minute<? LIMIT 32)`).bind(minute-1).run()
}

export async function spectatorLink(db,player,code,tokenHash,now=Date.now()) {
  // Do not issue an unusable link if only the first spectator migration ran.
  await db.prepare('SELECT reads FROM chess_spectator_daily WHERE utc=?')
    .bind(new Date(now).toISOString().slice(0,10)).first()
  const insertion=db.prepare(`INSERT INTO chess_spectators (code,seat,created,issued,token_hash)
    SELECT code,?,created,?,? FROM chess_rooms
    WHERE code=? AND expires>? AND state='active' AND (white=? OR black=?)`)
    .bind(player,now,tokenHash,code,now,player,player)
  const cleanup=db.prepare(`DELETE FROM chess_spectators WHERE token_hash IN (
    SELECT token_hash FROM chess_spectators WHERE code=? AND seat=?
    ORDER BY (token_hash=?) DESC,issued DESC,token_hash DESC LIMIT -1 OFFSET 16)`).bind(code,player,tokenHash)
  const [result]=await db.batch([insertion,cleanup])
  if(result.meta.changes!==1) missing()
}

export async function spectatorRead(db,tokenHash,now=Date.now()) {
  const row=await db.prepare(`SELECT r.code,r.white,r.black,r.state,r.revision,r.created,r.updated,r.data
    FROM chess_rooms r JOIN chess_spectators s ON s.code=r.code AND s.created=r.created
    WHERE s.token_hash=? AND r.expires>? AND r.state IN ('active','finished')`)
    .bind(tokenHash,now).first()
  if(!row) missing()
  const room=unpack(row)
  const date=new Date(now).toISOString().slice(0,10)
  const admitted=await db.prepare(`INSERT INTO chess_spectator_daily (utc,reads) VALUES (?,1)
    ON CONFLICT(utc) DO UPDATE SET reads=reads+1 WHERE reads<? RETURNING reads`)
    .bind(date,spectatorDailyLimit).first()
  if(!admitted)fail(429,'spectator_quota')
  if(admitted.reads===1)await db.prepare(`DELETE FROM chess_spectator_daily WHERE utc IN
    (SELECT utc FROM chess_spectator_daily WHERE utc<? LIMIT 32)`).bind(date).run()
  // A spectator sees a fallen flag but never writes the game. The next
  // player request stores this same result with this same revision.
  // A move received in time may still be committing, so a just fallen flag
  // is provisional and the page must look again.
  let provisional=false
  if(flag(room,room.position,now,flagMargin)) {
    room.revision++
    provisional=now<room.updatedAt+spectatorSettle
  }
  return {state:room.state,revision:room.revision,moves:room.moves,result:room.result,reason:room.reason,
    createdAt:row.created,updatedAt:room.updatedAt,...(provisional?{provisional}:{}),...(room.clock?{clock:clockView(room,now)}:{})}
}

// A little work on real entries instead of a scheduled job or an unbounded
// delete. Expired games are inaccessible even before this physical cleanup.
export async function prune(db,now) {
  await db.batch([db.prepare(`DELETE FROM chess_rooms WHERE code IN
    (SELECT code FROM chess_rooms WHERE expires<=? ORDER BY expires LIMIT 24)`).bind(now),
    db.prepare(`DELETE FROM chess_invites WHERE (utc,bucket) IN
      (SELECT utc,bucket FROM chess_invites WHERE utc<? LIMIT 32)`).bind(new Date(now).toISOString().slice(0,10))])
}

// Conditional write of a clock event found while reading. A false result
// means another request changed the game first.
async function stamp(db,room,event,now) {
  const revision=room.revision
  if(event!=='early') room.revision++
  const stmt=db.prepare(`UPDATE chess_rooms SET state=?,revision=?,updated=?,expires=?,data=?
    WHERE code=? AND created=? AND revision=?`).bind(room.state,room.revision,room.updatedAt,expiry(room),
      payload(room),room.code,room.createdAt,revision)
  return commit(db,stmt,new Date(now).toISOString().slice(0,10),event==='flag'?'finished':null)
}

export async function apply(db,request,now=Date.now(),attempt=0) {
  const {action,player,code,body,createdAt,last,allowance,clocks}=request
  // Re-read after losing a race with another request for the same game.
  const again=()=>attempt<3?apply(db,request,now,attempt+1):fail(503,'busy')
  const date=new Date(now).toISOString().slice(0,10)
  if(action==='list') {
    const {results}=await db.prepare(`SELECT * FROM chess_rooms WHERE ${pending}
      ORDER BY updated DESC,code LIMIT 32`).bind(player,now).all()
    const rows=[]
    let skipped=0
    for(const row of results) {
      let room,fallen
      try {
        room=unpack(row)
        // Listing closes overdue games but does not deliver their positions.
        fallen=flag(room,room.position,now,flagMargin)
      } catch {skipped++;continue}
      if(fallen && !await stamp(db,room,'flag',now)) return again()
      rows.push(view(room,player,now))
    }
    return {rooms:rows.filter(r=>r.state!=='finished'),pending:rows.filter(r=>r.state==='finished'),
      ...(skipped?{skipped}:{})}
  }
  if(action==='create') {
    if(!Array.isArray(allowance) || allowance.length!==2) fail(503,'unavailable')
    const args=[player,now,1,date,dailyLimit,...allowance]
    const white=body.color==='random'?(crypto.getRandomValues(new Uint8Array(1))[0]&1)===0:body.color==='w'
    const room={state:'waiting',white:white?player:null,black:white?null:player,
      createdAt:now,updatedAt:now,revision:1,moves:[],result:'*',reason:null,position:checkpoint(createBoard()),
      ...(body.clock?{clock:newClock(body.clock)}:{})}
    await prune(db,now)
    for(let i=0;i<4;i++) {
      room.code=randomCode()
      const stmt=db.prepare(`INSERT OR IGNORE INTO chess_rooms
        (code,white,black,state,revision,created,updated,expires,data)
        SELECT ?8,?9,?10,'waiting',1,?2,?2,?11,?12 WHERE ${fits} AND ${available} AND ${localAllowance}`)
        .bind(...args,room.code,room.white,room.black,expiry(room),payload(room))
      if(await commit(db,stmt,date,'created',allowance)) return view(room,player,now)
      const status=await db.prepare(`SELECT ${fits} AS fits,${available} AS available,${localAllowance} AS allowed`)
        .bind(...args).first()
      if(!status.available) fail(429,'quota')
      if(!status.allowed) fail(429,'create_limit')
      if(!status.fits) fail(409,'room_limit')
    }
    fail(503,'busy')
  }
  // An unchanged watch reads the revision, never the serialized game.
  if(action==='watch') {
    const current=await db.prepare(`SELECT revision,state,json_extract(data,'$.clock') AS clock,
      json_array_length(data,'$.moves') AS ply,updated FROM chess_rooms WHERE code=?1 AND created=?2
      AND expires>?3 AND (white=?4 OR black=?4)`).bind(code,createdAt,now,player).first()
    if(!current) missing()
    if(current.revision===last) {
      const end=current.clock && flagTime({state:current.state,clock:JSON.parse(current.clock),
        moves:{length:current.ply},updatedAt:current.updated})
      if(!end || now<end+flagMargin) return null
    }
  }
  const row=await db.prepare('SELECT * FROM chess_rooms WHERE code=? AND expires>?').bind(code,now).first()
  if(!row || (createdAt!=null && row.created!==createdAt)) missing()
  const room=unpack(row)
  const color=colorOf(room,player)
  if(action==='join') {
    if(color) return view(room,player,now)
    if(room.state!=='waiting') fail(409,room.state==='active'?'full':room.state)
    // A tab from before clocks would play without seeing its time run.
    if(room.clock && !clocks) fail(409,'clock')
    room[room.white?'black':'white']=player
    room.state='active'
  } else {
    if(!color) missing()
    if(action==='read'||action==='watch') {
      const event=observe(room,room.position,player,now)
      // An early start may lose to a newer write, which already replaced it.
      if(event && !await stamp(db,room,event,now) && event!=='early') return again()
      return view(room,player,now)
    }
    // A request that arrives after the flag changes nothing but the result.
    // The player to move may still be writing a move received in time:
    // nobody else closes the game until the grace for readers has passed.
    const margin=color===turnOf(room)?0:flagMargin
    if(action!=='ack' && flag(room,room.position,now,margin))
      return await stamp(db,room,'flag',now)?view(room,player,now):again()
    if(action==='ack') {
      if(room.revision!==body.revision) fail(409,'stale')
      if(room.state!=='finished') fail(409,'state')
      const field=color==='w'?'white_ack':'black_ack',at=Math.max(room.updatedAt,now)
      // No version bump. Both players can acknowledge the same result
      // concurrently without overwriting each other's receipts.
      await db.prepare(`UPDATE chess_rooms SET ${field}=?1, expires=CASE
        WHEN coalesce(white_ack,black_ack) IS NULL THEN expires
        ELSE min(expires,max(updated+604800000,max(?1,coalesce(white_ack,black_ack))+86400000)) END
        WHERE code=?2 AND created=?3 AND revision=?4 AND ${field} IS NULL`)
        .bind(at,code,room.createdAt,room.revision).run()
      return view(room,player,now)
    }
    room.position=play(room,player,action,body,room.position,now)
  }
  if(action!=='offer' && action!=='decline') room.updatedAt=Math.max(now,room.updatedAt+1)
  room.revision++
  const joining=action==='join'
  const stmt=joining?db.prepare(`UPDATE chess_rooms SET white=?4,black=?5,state='active',revision=revision+1,
    updated=?6,expires=?7 WHERE code=?8 AND created=?9 AND revision=?10 AND state='waiting' AND ${fits}`)
    .bind(player,now,0,room.white,room.black,room.updatedAt,expiry(room),code,row.created,row.revision)
    :db.prepare(`UPDATE chess_rooms SET state=?,revision=revision+1,updated=?,expires=?,data=?
      WHERE code=? AND created=? AND revision=?`).bind(room.state,room.updatedAt,expiry(room),payload(room),
        code,row.created,row.revision)
  const event=joining?'started':room.state==='finished'?'finished':null
  if(!await commit(db,stmt,date,event)) {
    if(joining) {
      const current=await db.prepare('SELECT * FROM chess_rooms WHERE code=? AND created=?').bind(code,row.created).first()
      if(!current) missing()
      const game=unpack(current)
      if(colorOf(game,player)) return view(game,player,now)
      fail(409,game.state==='waiting'?'room_limit':game.state==='active'?'full':game.state)
    }
    // A draw offer may slip in between reading and writing a timed move.
    if(action==='move' && room.clock) return again()
    fail(409,'stale')
  }
  return view(room,player,now)
}
