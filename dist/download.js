export function download(filename,data,type) {
  const a=document.createElement('a')
  a.href=URL.createObjectURL(data instanceof Blob?data:new Blob([data],{type}))
  a.download=filename
  try {a.click()} finally {setTimeout(()=>URL.revokeObjectURL(a.href),30000)}
}

// The flat board is a DOM grid. Use the same SVGs and square colours at a
// fixed size so a phone can save a crisp diagram without browser chrome.
function diagram(squares) {
  const canvas=document.createElement('canvas')
  const size=160
  canvas.width=canvas.height=8*size
  const ctx=canvas.getContext('2d')
  ctx.font='bold 27px "DM Sans", sans-serif'
  squares.forEach((cell,i)=>{
    const has=name=>cell.classList.contains(name)
    const style=getComputedStyle(cell)
    ctx.save()
    ctx.translate(i%8*size,Math.floor(i/8)*size)
    function paint(fill) {
      ctx.fillStyle=fill
      ctx.fillRect(0,0,size,size)
    }
    paint(style.backgroundColor)
    if(has('check')){
      const glow=ctx.createRadialGradient(80,80,0,80,80,113)
      glow.addColorStop(.25,'#fc8d7b')
      glow.addColorStop(.48,'#de524bd9')
      glow.addColorStop(.8,'#de524b00')
      paint(glow)
    } else if(!has('selected')){
      if(has('mark'))paint('#ffc94f75')
      else if(has('last'))paint('#fadd5e69')
    }
    const border=has('illegal')?'#db503a':has('retry')?'#f6b539':has('mark')?'#efab29':null
    if(border){
      ctx.strokeStyle=border
      ctx.lineWidth=10
      ctx.strokeRect(5,5,150,150)
    }
    const img=cell.querySelector('img')
    if(img){
      if(!img.naturalWidth)throw Error('Missing piece')
      ctx.drawImage(img,10,10,140,140)
    }
    if(has('target')||has('capture')){
      ctx.beginPath()
      ctx.arc(80,80,has('capture')?71:26,0,Math.PI*2)
      if(has('capture')){
        ctx.strokeStyle='#164b3c70'
        ctx.lineWidth=11
        ctx.stroke()
      } else {
        ctx.fillStyle='#17453565'
        ctx.fill()
      }
    }
    for(const label of cell.querySelectorAll('.file,.rank')){
      const rank=label.classList.contains('rank')
      const labelStyle=getComputedStyle(label)
      ctx.fillStyle=labelStyle.backgroundColor
      ctx.fillRect(rank?7:129,rank?6:124,24,30)
      ctx.fillStyle=labelStyle.color
      ctx.textAlign='center'
      ctx.fillText(label.textContent,rank?19:141,rank?31:149)
    }
    ctx.restore()
  })
  return canvas
}

export function boardPng(squares,scene) {
  // Read the new WebGL frame synchronously before the browser discards it.
  // No persistent drawing buffer, second renderer, screen or tab permissions.
  return new Promise((resolve,reject)=>{
    const canvas=scene?scene.render():diagram(squares)
    if(!canvas?.width||!canvas.height)throw Error('Board unavailable')
    canvas.toBlob(blob=>blob?resolve(blob):reject(Error('PNG encoding failed')),'image/png')
  })
}
