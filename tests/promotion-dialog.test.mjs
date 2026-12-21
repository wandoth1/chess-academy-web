import test from 'node:test'
import assert from 'node:assert/strict'
import {dialogPointerGuard} from '../dist/drag.js'

function setup() {
  let closed=0,selected=0
  const bindings={}
  const dialog={
    dataset:{dialog:'promote'},
    getBoundingClientRect:()=>({left:80,right:220,top:100,bottom:200}),
    addEventListener:(type,fn)=>{bindings[type]=fn}
  }
  const button={}
  const show=dialogPointerGuard(dialog,()=>closed++)
  function emit(type,target=dialog,extra={}) {
    let stopped=false,prevented=false
    bindings[type]({type,target,clientX:target===button?150:30,clientY:120,
      detail:1,button:0,pointerId:6,pointerType:'touch',isPrimary:true,...extra,
      preventDefault(){prevented=true},stopPropagation(){stopped=true}})
    if(!stopped && target===button && type==='click') selected++
    return {closed,selected,prevented}
  }
  return {emit,button,show}
}

test('castle promotion waits for a new press, even if the late click lands on the queen',()=>{
  const {emit,button,show}=setup()
  show()
  assert.equal(emit('click').closed,0)
  assert.deepEqual(emit('click',button),{closed:0,selected:0,prevented:true})
  emit('pointerdown',button)
  assert.equal(emit('click',button).selected,1)
  show()
  assert.equal(emit('click',button,{detail:0,pointerType:'',pointerId:-1}).selected,2)
})

test('dialog dismisses only a matching press and click on the backdrop',()=>{
  const {emit,button,show}=setup()
  emit('pointerdown',button)
  assert.equal(emit('click').closed,0)
  emit('pointerdown',undefined,{clientX:110})
  assert.equal(emit('click').closed,0)
  emit('pointerdown')
  emit('pointercancel')
  assert.equal(emit('click').closed,0)
  emit('pointerdown')
  show()
  assert.equal(emit('click').closed,0)
  emit('pointerdown')
  assert.equal(emit('click',undefined,{pointerId:7}).closed,0)
  emit('pointerdown')
  assert.equal(emit('click').closed,1)
})
