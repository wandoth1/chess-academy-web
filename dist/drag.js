// A touch completed on the board can dispatch a compatibility click into
// a dialog which was just opened by pointerup. Require a fresh press there.
export function dialogPointerGuard(modal,close) {
  let press
  const reset=()=>{press=null}
  function backdrop(event) {
    if(event.target!==modal) return false
    const box=modal.getBoundingClientRect()
    return event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom
  }
  modal.addEventListener('pointerdown',event=>{
    if(event.isPrimary && event.button===0)
      press={id:event.pointerId,outside:backdrop(event)}
  },true)
  modal.addEventListener('pointercancel',reset)
  modal.addEventListener('click',event=>{
    const started=press
    reset()
    // Keyboard and assistive activation have no preceding pointer events.
    if(!event.detail && !event.pointerType) return
    if(!started || (event.pointerId>0 && event.pointerId!==started.id)) {
      if(modal.dataset.dialog==='promote') {
        event.preventDefault()
        event.stopPropagation()
      }
      return
    }
    if(started.outside && backdrop(event)) close()
  },true)
  return reset
}

// Touches outside the student's pieces keep the page's normal scrolling.
export function dragPieces(board,{read,send}) {
  let drag,ignore
  const squareAt=(x,y)=>document.elementFromPoint(x,y)?.closest('[data-square]')
  function clear() {
    if(!drag) return
    drag.sprite?.remove()
    drag.over?.classList.remove('drag-over')
    drag.cell.classList.remove('drag-origin')
    const id=drag.id
    drag=null
    if(board.hasPointerCapture(id)) board.releasePointerCapture(id)
  }
  board.addEventListener('pointerdown',event=>{
    ignore=null
    const s=read(),cell=event.target.closest('.sq')
    if(!event.isPrimary || event.button!==0 || !cell || s.board.locked || s.gallery || drag) return
    const from=cell.dataset.square
    if(s.board.pieces[from]?.[0]!==s.board.turn) return
    drag={from,cell,version:s.version,id:event.pointerId,x:event.clientX,y:event.clientY}
  })
  board.addEventListener('pointermove',event=>{
    if(!drag||event.pointerId!==drag.id) return
    const {clientX:x,clientY:y}=event
    if(drag.version!==read().version || read().gallery) return clear()
    if(!drag.sprite) {
      if(Math.hypot(drag.x-x,drag.y-y)<6) return
      const img=drag.cell.querySelector('img')
      if(!img) return clear()
      board.setPointerCapture(event.pointerId)
      drag.sprite=img.cloneNode()
      drag.sprite.className='drag-piece'
      drag.sprite.style.width=drag.cell.getBoundingClientRect().width+'px'
      drag.sprite.alt=''
      document.body.append(drag.sprite)
      drag.cell.classList.add('drag-origin')
    }
    drag.sprite.style.transform='translate3d('+x+'px,'+y+'px,0) translate(-50%,-50%)'
    const over=squareAt(x,y)
    if(drag.over!==over) {
      drag.over?.classList.remove('drag-over')
      drag.over=over
      over?.classList.add('drag-over')
    }
  })
  document.addEventListener('pointerup',event=>{
    if(!drag||event.pointerId!==drag.id) return
    const {sprite,from,version}=drag
    const cell=squareAt(event.clientX,event.clientY)
    clear()
    if(!sprite) return
    ignore=event.pointerId
    if(cell && board.contains(cell) && !read().gallery)
      send('drag',{from,to:cell.dataset.square,version})
  })
  board.addEventListener('click',event=>{
    if(ignore!==null && ignore!==undefined && event.detail!==0) event.stopPropagation()
    ignore=null
  },true)
  document.addEventListener('pointercancel',clear)
  board.addEventListener('lostpointercapture',event=>{if(event.target===board) clear()})
  window.addEventListener('blur',clear)
  window.addEventListener('keydown',e=>{if(e.key==='Escape') clear()})
  return ()=>{if(drag && (drag.version!==read().version||read().gallery)) clear()}
}
