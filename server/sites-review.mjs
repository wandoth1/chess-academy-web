import {checkReview,initialReview,reviewEdit,reviewPacket,createReviewBoard} from './review-protocol.mjs'
import {RequestError} from './room-rules.mjs'

// A Sites socket may be attached to a different worker than its peer.
// Save a single replaceable diagram only on edits. A watch never renews it.
// Neither the original game nor its expiry/acknowledgements are updated.
const ttl=15*60_000
const authorized=`g.code=?1 AND g.created=?2 AND g.revision=?3 AND g.state='finished'
  AND g.expires>?4 AND (g.white=?5 OR g.black=?5)`
const expired=()=>{throw new RequestError(404,'not_found')}

export function sitesReview(db,room,seat,send) {
  checkReview(room,seat)
  const {code,createdAt,revision,player}=seat
  const verify=createReviewBoard(room)
  let last
  const params=now=>[code,createdAt,revision,now,player]
  async function snapshot(force,compact=false,silent=false) {
    const now=Date.now()
    // The other tab may have renewed the diagram just before the old TTL.
    // D1 is authoritative. Never transfer an unchanged frame on a watch.
    const row=await db.prepare(`SELECT r.session_id,r.version,
      CASE WHEN r.session_id=?6 AND r.version=?7 THEN NULL ELSE r.frame END AS frame
      FROM chess_rooms g LEFT JOIN chess_review r ON r.code=g.code AND r.expires>?4
      WHERE ${authorized}`).bind(...params(now),last?.sessionId??null,last?.version??-1).first()
    // A socket cannot follow a replacement study. Reauthentication on a
    // new channel tells the student about the reset before accepting edits.
    if(!row || last?.version>0 && (row.session_id!==last.sessionId || row.version<last.version)) expired()
    if(last && (row.version??0)===last.version) {
      if(!silent) send(force?reviewPacket(last):compact?'u':{type:'unchanged'})
      return false
    }
    // No DB write merely for opening. The first successful edit atomically
    // assigns the session ID observed by all participants.
    last=row.version==null?initialReview(room,'empty'):{
      sessionId:row.session_id,version:row.version,frame:verify.apply(JSON.parse(row.frame))}
    send(reviewPacket(last))
    return true
  }
  async function edit(msg) {
    const next=reviewEdit(msg,last,verify)
    if(next) {
      const now=Date.now()
      // Check the session and revision together. An old editor must not
      // overwrite a newer incarnation that reached the very same revision.
      const stmt=db.prepare(`INSERT INTO chess_review(code,version,expires,frame,session_id)
        SELECT g.code,?6,min(g.expires,?7),?8,?10 FROM chess_rooms g WHERE ${authorized}
          AND (?9=0 OR EXISTS(SELECT 1 FROM chess_review WHERE code=?1 AND session_id=?10 AND version=?9 AND expires>?4))
        ON CONFLICT(code) DO UPDATE SET version=excluded.version,expires=excluded.expires,frame=excluded.frame,
          session_id=excluded.session_id
        WHERE (chess_review.session_id=?10 AND chess_review.version=?9 AND chess_review.expires>?4)
           OR (?9=0 AND chess_review.expires<=?4)`)
        .bind(...params(now),next.version,now+ttl,JSON.stringify(next.frame),last.version,next.sessionId)
      // Only a new diagram pays for cleanup. Ordinary gameplay also works
      // if the optional review migration is absent.
      const write=last.version?await stmt.run():(await db.batch([stmt,
        db.prepare(`DELETE FROM chess_review WHERE code IN
          (SELECT code FROM chess_review WHERE expires<=? ORDER BY expires LIMIT 24)`).bind(now)]))[0]
      if(write.meta.changes===1) {
        last=next
        send(reviewPacket(last,null,'ack'))
        return
      }
    }
    send({type:'error',error:'conflict'})
    await snapshot(true)
  }
  return {snapshot,edit}
}
