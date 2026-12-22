import {test} from 'node:test'
import assert from 'node:assert/strict'
import {boardPng} from '../dist/download.js'

test('WebGL vuelve a dibujar y lee el PNG en el mismo turno aunque lleve tiempo en reposo',async()=>{
  let readable=false
  const image=new Blob(['castle'],{type:'image/png'})
  const scene={render(){
    readable=true
    queueMicrotask(()=>{readable=false})
    return {width:600,height:500,toBlob(callback,type){
      assert.equal(type,'image/png')
      assert.equal(readable,true)
      queueMicrotask(()=>callback(image))
    }}
  }}
  assert.equal(await boardPng(null,scene),image)
})

test('Un contexto perdido, un lienzo vacío o un fallo de codificación no producen una descarga',async()=>{
  for(const canvas of [undefined,{width:0,height:480},{width:500,height:640,toBlob(done){done(null)}}]){
    await assert.rejects(boardPng(null,{render:()=>canvas}))
  }
})

test('El diagrama en 2D usa las 64 casillas visibles y conserva el giro y las piezas',async t=>{
  const labels=[],pieces=[],tiles=[]
  let x,y
  const ctx={
    save(){},restore(){},translate(left,top){x=left;y=top},
    fillRect(a,b,w,h){if(w===160&&h===160)tiles.push(this.fillStyle)},
    fillText(label){labels.push([label,x,y])},
    drawImage(img){pieces.push([img.id,x,y])}
  }
  const canvas={getContext:()=>ctx,toBlob(done){done(new Blob(['diagram']))}}
  const env={document:{createElement:()=>canvas},getComputedStyle:el=>el}
  for(const [name,value] of Object.entries(env)){
    const descriptor=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{value,configurable:true})
    t.after(()=>{if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name]})
  }
  const squares=Array.from({length:64},(_,i)=>({
    backgroundColor:(i+Math.floor(i/8))%2?'brown':'cream',
    classList:{contains:()=>false},
    querySelector:()=>i===0?{id:'wR',naturalWidth:42}:null,
    querySelectorAll:()=>i===63?[{textContent:'a',classList:{contains:()=>false}}]:[]
  }))
  await boardPng(squares,null)
  assert.deepEqual([canvas.width,canvas.height],[1280,1280])
  assert.equal(tiles.length,64)
  assert.equal(tiles[0],'cream')
  assert.equal(tiles[8],'brown')
  assert.deepEqual(pieces,[['wR',0,0]])
  assert.deepEqual(labels,[['a',1120,1120]])
})
