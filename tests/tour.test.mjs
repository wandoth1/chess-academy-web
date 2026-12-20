import {test} from 'node:test'
import assert from 'node:assert/strict'
import {canStartLesson,tourBusy,tourPlacement} from '../dist/tour.js'

const state=()=>({mode:'learn',stats:{},trainer:{},play:{},puzzle:{},board:{},lesson:{}})
test('Solo se puede abrir una recomendación desde una lección disponible',()=>{
  assert.equal(canStartLesson(state()),true)
  for(const partial of [{mode:'play'},{mode:'puzzles'},{mode:'progress'},{doingPlan:true},
    {trainer:{open:true}},{stats:{conflict:true}},{stats:{blocked:true}},{board:{ply:1}},
    {board:{selected:'e2'}},{lesson:{step:1}},{lesson:{hints:1}}])
    assert.equal(canStartLesson({...state(),...partial}),false,JSON.stringify(partial))
  assert.equal(canStartLesson({...state(),board:{ply:2},lesson:{complete:true}}),true)
})
test('Las operaciones pendientes impiden entrar en la visita',()=>{
  assert.equal(tourBusy(state()),false)
  for(const partial of [{analyzing:true},{comparing:true},{stats:{restoring:true}},{trainer:{busy:true}},
    {puzzle:{checking:true}},{puzzle:{assessing:true}},{play:{reviewing:true}},{play:{thinking:true}},
    {board:{promotion:true}}]) {
    const s={...state(),...partial}
    assert.equal(tourBusy(s),true,JSON.stringify(partial))
    assert.equal(canStartLesson(s),false)
  }
})
test('El diálogo deja visible la sección destacada en ambos extremos de cada pantalla',()=>{
  for(const [w,h] of [[320,568],[390,844],[683,384],[1366,768],[1920,1080]]) {
    for(const top of [0,h-52]) for(const left of [0,w-80]) {
      const target={width:80,height:52,top,left,right:left+80,bottom:top+52}
      const width=Math.min(w-32,408),height=Math.min(620,h-32)
      const {x,y,room}=tourPlacement(w,h,width,height,target)
      assert.ok(room>=230)
      assert.ok(x>=16 && x+width<=w-16)
      assert.ok(y>=16 && y+Math.min(room,height)<=h-16)
      assert.ok(top===0 ? y>=target.bottom+16 : y+Math.min(room,height)<=top-16)
    }
  }
})
test('Un control oculto o cortado deja el diálogo centrado y sin foco visual falso',()=>{
  assert.ok(tourPlacement(390,844,358,510,{width:96,height:44,top:-.25,bottom:43.75,left:0,right:96}).room)
  for(const r of [null,{width:0,height:0},{width:30,height:40,top:-1,bottom:39,left:0,right:30},
    {width:30,height:40,top:140,bottom:180,left:0,right:30}])
    assert.deepEqual(tourPlacement(400,320,340,270,r),{x:30,y:25})
})
