import {Chess} from './vendor/chess.js'
import {pieceArt} from './piece-art.js'

// Only interpolate moves that have already been validated and executed by the
// controller. Undo, setup changes, retries and different activities snap to state.
export function animationFrames(before,after) {
  if(!before || before.flipped!==after.flipped || before.positionId!==after.positionId) return []
  const count=after.ply-before.ply
  if((count!==1 && count!==2) || after.keys.at(-count-1)!==before.key) return []
  const moves=after.recent.slice(-count)
  const frames=[]
  let board=before
  for(const [index,uci] of moves.entries()) {
    const from=uci.slice(0,2),to=uci.slice(2,4)
    let next=after
    // Both halves of a guided turn may arrive together. The saved position
    // between them includes underpromotions, castling and en passant.
    if(index<count-1) {
      const b=new Chess(after.keys.at(-2)+' 0 1')
      const pieces={}
      for (const p of b.board().flat()) if(p) pieces[p.square]=p.color+p.type.toUpperCase()
      next={pieces,flipped:after.flipped}
    }
    const piece=board.pieces[from]
    if(!piece || !next.pieces[to]) return []
    const paths=[{from,to}]
    if (piece[1]==='K' && from[0]==='e' && ['g','c'].includes(to[0]) && from[1]===to[1]) {
      const short=to[0]==='g'
      paths.push({from:(short?'h':'a')+from[1],to:(short?'f':'d')+from[1]})
    }
    const captured=Object.keys(board.pieces).find(sq=>board.pieces[sq][0]!==piece[0] &&
      board.pieces[sq]!==next.pieces[sq])
    // A two-ply replay can be a capture followed by a recapture. Show each
    // model beside the board only once its own capture has landed.
    if(next!==after) for(const side of ['losses','captures']) {
      if(!board[side] || !after[side]) continue
      const row=board[side],lost=after[side][row.length]
      next[side]=lost && lost===board.pieces[captured]?[...row,lost]:row
    }
    const distance=Math.hypot(from.charCodeAt(0)-to.charCodeAt(0),Number(from[1])-Number(to[1]))
    frames.push({board,next,paths,captured,distance})
    board=next
  }
  return frames
}

// Both renderers use the same timed queue. A fast engine reply can arrive
// before the player's move has landed. It follows it, never replaces it.
export function enqueue(queue,before,after,now) {
  const frames=animationFrames(before,after)
  if(!frames.length) return []
  if(!queue.length) frames[0].start=now
  return queue.concat(frames)
}

export function sample(step,now) {
  const duration=step.board.pieces[step.paths[0].from][1]==='N'?300:240+Math.max(0,step.distance-2)*12
  const t=Math.max(0,Math.min(1,(now-step.start)/duration))
  const k=t*t*(3-2*t)
  // Retire the captured model as the moving base approaches its footprint.
  const f=Math.min(1,Math.max(0,((1-k)*step.distance-.36)/.64))
  return {t,k,lift:Math.sin(Math.PI*t),fade:f*f*(3-2*f)}
}

const sprites=new Map()
let previous,queue=[],frame=0,layer,reduced

function stop() {
  cancelAnimationFrame(frame)
  frame=0
  queue=[]
  sprites.clear()
  if(layer) {
    layer.parentNode?.classList.remove('in-motion')
    layer.remove()
    layer=null
  }
}

export function tileAt(index,flipped) {
  const pos=flipped?63-index:index
  const file='abcdefgh'[pos%8],rank=8-Math.floor(pos/8)
  return {pos,file,rank,sq:file+rank}
}

export function coords(square,flipped) {
  const x=square.charCodeAt(0)-97
  const y=8-Number(square[1])
  return flipped?[7-x,7-y]:[x,y]
}

function prepare(board,step) {
  layer??=document.createElement('div')
  layer.setAttribute('aria-hidden','true')
  layer.className='move-layer'
  sprites.clear()
  layer.replaceChildren()
  // The actual board already contains the final marks. Show only the move
  // currently in flight while an automated reply is still queued.
  for(const sq of [step.paths[0].from,step.paths[0].to]) {
    const mark=document.createElement('span')
    const [x,y]=coords(sq,step.board.flipped)
    mark.style.left=x*12.5+'%'
    mark.style.top=y*12.5+'%'
    layer.append(mark)
  }
  for(const [sq,code] of Object.entries(step.board.pieces)) {
    const img=document.createElement('img')
    img.src=pieceArt[code]
    img.alt=''
    const [x,y]=coords(sq,step.board.flipped)
    img.style.left=(x*12.5+.75)+'%'
    img.style.top=(y*12.5+.75)+'%'
    sprites.set(sq,img)
    layer.append(img)
  }
  for(const {from} of step.paths) sprites.get(from).style.zIndex='2'
  board.append(layer)
  board.classList.add('in-motion')
}

function paint(board,now) {
  const step=queue[0]
  if(!step) return
  const {t,k,lift,fade}=sample(step,now)
  if(t===1) {
    queue.shift()
    if(!queue.length) return stop()
    queue[0].start=now+55
    prepare(board,queue[0])
  } else {
    if(step.captured) sprites.get(step.captured).style.opacity=String(fade)
    for(const {from,to} of step.paths) {
      const [x,y]=coords(from,step.board.flipped)
      const [endX,endY]=coords(to,step.board.flipped)
      const piece=step.board.pieces[from][1]
      const arc=step.paths.length>1&&piece==='R'?(y===0?1:-1)*.52*lift:0
      // An SVG sprite spans 88% of a square.
      const tx=100*(endX-x)*k/.88
      const ty=100*((endY-y)*k+arc)/.88
      const scale=1+lift*(piece==='N'?.15:.06)
      sprites.get(from).style.transform='translate3d('+tx+'%,'+ty+'%,0) scale('+scale+')'
    }
  }
  frame=requestAnimationFrame(time=>paint(board,time))
}

export function animateBoard(board,next,visible) {
  if(!reduced) {
    reduced=matchMedia('(prefers-reduced-motion: reduce)')
    reduced.addEventListener('change',stop)
    board.addEventListener('pointerdown',stop)
    board.addEventListener('keydown',stop)
  }
  const before=previous
  previous=visible?next:null
  if(!visible||!before||reduced.matches) return stop()
  if(before.positionId===next.positionId && before.flipped===next.flipped &&
      before.key===next.key && before.ply===next.ply) return
  queue=enqueue(queue,before,next,performance.now())
  if(!queue.length) return stop()
  if(!frame) {
    prepare(board,queue[0])
    frame=requestAnimationFrame(time=>paint(board,time))
  }
}
