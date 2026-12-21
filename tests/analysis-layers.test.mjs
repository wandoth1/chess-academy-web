import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from '../dist/vendor/chess.js'
import { key, lookup, sanEs, standard } from '../dist/game.js'
import { lessons } from '../dist/lessons.js'
import { analysisLayers } from '../dist/analysis-layers.js'
import { wasmEngine } from './wasm-worker.mjs'

const fen=id=>lessons.find(l=>l.id===id).fen
const cp=value=>({type:'cp',value})
const mate=value=>({type:'mate',value})
const after=(fen,uci)=>lookup(new Chess(fen),uci).after
const e4=after(standard,'e2e4')

function layers(fen,move,continuation=[],score,keys) {
  const best=lookup(new Chess(fen),move)
  assert(best)
  const result={bestmove:move,pv:[move,...continuation],score}
  const before=structuredClone({result,keys})
  const out=analysisLayers(fen,result,{historyKeys:keys})
  assert.deepEqual({result,keys},before)
  assert.deepEqual(Object.keys(out).sort(),['detail','score','simple'])
  if(/Stockfish (?:estima|calcula)/.test(out.detail)) assert.deepEqual(out.score,{type:score.type,value:score.value})
  else assert.equal(out.score,null)
  assert(out.simple.includes(sanEs(best.san)),out.simple)
  assert.equal(typeof out.detail,'string')
  assert.doesNotMatch(out.simple,/stockfish|valoraci|estim|\bcp\b|\bpv\b|variante|profundidad|continuación|[+-]\d|\d,\d/i)
  assert.doesNotMatch(out.simple+out.detail,/undefined|null|NaN|\uFFFD|\bde el\b|\ba el\b|controla \./)
  return out
}

test('Tras 1.e4 el motivo coincide con la sugerencia real y deja las respuestas para el detalle',()=>{
  const black=layers(e4,'e7e5',['g1f3','b8c6'],cp(-29))
  assert.deepEqual(black.score,cp(-29))
  assert.match(black.simple,/e5.*peón de e7.*centro.*d4/)
  assert.doesNotMatch(black.simple,/Cf3|Cc6|ataca.*e4/)
  assert.match(black.detail,/\+0,29 para las blancas.*e5 Cf3 Cc6/)
  assert.match(layers(e4,'c7c5').simple,/c5.*peón de c7.*centro.*d4/)
  assert.match(layers(e4,'g8f6').simple,/Cf6.*caballo de f6 ataca al peón de e4/)
  assert.match(layers(e4,'d7d5').simple,/d5.*centro.*e4/)
  for(const m of new Chess(e4).moves({verbose:true})) layers(e4,m.lan)
})

test('Un peón que cruza el centro descubre el ataque de su alfil o ataca una dama',()=>{
  const white='r3k2r/1b1p1ppp/4pn2/p1q5/1pP1P3/1P3B2/P2N1PPP/R2Q1RK1 w kq - 2 15'
  const black='1kr5/qpr2p1p/p1n1p1pP/2PpP3/1P6/P1R1Q3/4BPP1/1KR5 b - - 0 27'
  assert.match(layers(white,'e4e5').simple,/e5.*descubierta.*e4.*alfil de f3.*alfil de b7/)
  assert.match(layers(black,'d5d4').simple,/d4.*peón de d5.*ataca.*dama de e3/)
})

test('Un análisis del Stockfish WASM local usa la jugada del motor y respeta su signo',async t=>{
  const {engine}=wasmEngine(t)
  const result=await engine.search(standard,{moves:['e2e4'],level:20,nodes:5000,ms:1500})
  const best=lookup(new Chess(e4),result.bestmove)
  assert(best)
  const {simple,detail}=analysisLayers(e4,result)
  assert(simple.includes(sanEs(best.san)),simple)
  if(result.score?.type==='cp') {
    const score=(-result.score.value/100).toFixed(2).replace('.',',')
    assert(detail.includes(score+' para las blancas'),detail)
    assert(!simple.includes(score))
  }
})

test('Las valoraciones mantienen la perspectiva y el signo del mate',()=>{
  for(const sign of [-1,1]) {
    const white=layers(standard,'g1f3',['g8f6'],cp(sign*75))
    const black=layers(e4,'g8f6',['e4e5'],cp(sign*75))
    assert(white.detail.includes((sign>0?'+':'-')+'0,75 para las blancas'))
    assert(black.detail.includes((sign>0?'-':'+')+'0,75 para las blancas'))
    const winner=sign>0?'blancas':'negras'
    const line=layers(fen('doble'),'d5c7',[],mate(sign*4))
    assert(line.detail.includes('mate en 4 para las '+winner))
  }
  for(const score of [{...cp(90),lowerbound:true},{...cp(90),upperbound:true},{...cp(90),bound:true},
    {...cp(90),pov:'b'},cp(2.5),cp(NaN),mate(0),{type:'other',value:1}]) {
    const {detail}=layers(standard,'e2e4',['e7e5'],score)
    assert.match(detail,/e4 e5/)
    assert.doesNotMatch(detail,/estima|calcula|NaN/)
  }
})

test('Capturas, recapturas, pieza clavada y rey que toma sin entrar en jaque',()=>{
  const capture=layers(fen('primera-captura'),'e4d5',['d8d5'])
  assert.match(capture.simple,/exd5.*captura.*peón de d5.*puede capturar ese peón/)
  assert.doesNotMatch(capture.simple,/Dxd5/)
  assert.match(capture.detail,/exd5 Dxd5/)
  const pinned=layers(fen('clavada'),'d1d5')
  assert.match(pinned.simple,/Txd5.*Clavada.*caballo de e7.*rey en jaque/)
  assert.doesNotMatch(pinned.detail,/Clavada/)
  const king=layers(fen('rey'),'e4d3')
  assert.match(king.simple,/rey captura.*sin entrar en jaque/)
  assert.doesNotMatch(king.simple,/capturar (?:el|ese) rey/)
  assert.match(layers(fen('al-paso'),'e5d6').simple,/exd6.*al paso.*peón de d5.*este turno/)
})

test('Distingue dar jaque, descubrirlo, bloquearlo y dar mate sin confundir la pieza',()=>{
  const fork=layers(fen('doble'),'d5c7',['e8d7','c7a6'])
  assert.match(fork.simple,/Cc7\+.*jaque.*dama de a6/)
  assert.doesNotMatch(fork.simple,/Rd7|Cxa6/)
  assert.match(fork.simple,/Horquilla/)
  assert.match(fork.detail,/Cc7\+ Rd7 Cxa6/)
  assert.doesNotMatch(fork.detail,/Horquilla/)
  assert.match(layers(fen('bloqueo'),'f2f1').simple,/Tf1.*interpone.*a1.*h1/)
  assert.match(layers(fen('evitar-jaque'),'e1d1').simple,/Rd1.*resuelve el jaque/)
  const double='3k4/8/8/8/8/8/3B4/3R2K1 w - - 0 1'
  assert.match(layers(double,'d2g5').simple,/Ag5\+.*Jaque doble.*alfil de g5.*torre de d1/)
  assert.match(layers(double,'d2e3').simple,/Ae3\+.*torre de d1 da jaque/)
  const pastor=layers(fen('pastor'),'h5f7',[],mate(1))
  assert.match(pastor.simple,/Dxf7#.*mate.*alfil de c4 protege f7/)
  assert.match(pastor.detail,/mate en 1 para las blancas/)
  const loses=layers(fen('defensa-pastor'),'g8f6',['h5f7'],mate(-1))
  assert.match(loses.simple,/Cf6.*rival puede dar mate/)
  assert.doesNotMatch(loses.simple,/Dxf7/)
  assert.match(loses.detail,/mate en 1 para las blancas.*Cf6 Dxf7#/)
  assert.doesNotMatch(layers(fen('defensa-pastor'),'g8f6',[],cp(230)).detail,/2,30/)
  assert.match(layers(fen('defensa-pastor'),'g7g6').simple,/corta el ataque de la dama de h5 sobre f7/)
})

test('Ambos enroques y promociones, incluida la elección que evita ahogado',()=>{
  assert.match(layers(fen('enroque-corto'),'e1g1').simple,/O-O.*enroque corto.*g1.*torre a f1/)
  assert.match(layers(fen('enroque-largo'),'e8c8').simple,/O-O-O.*enroque largo.*c8.*torre a d8/)
  assert.match(layers(fen('promocion'),'e7e8q').simple,/e8=D.*convierte en dama/)
  assert.match(layers(fen('subpromocion'),'c7c8r').simple,/c8=T.*torre.*dama.*sin jugadas/)
  assert.match(layers(fen('subpromocion'),'c7c8q').simple,/c8=D.*tablas por ahogado/)
  assert.match(layers(fen('subpromocion'),'c7c8b').simple,/c8=A.*material insuficiente/)
})

test('Finales automáticos en la raíz y dentro de la variante, con prioridad para mate',()=>{
  const result={bestmove:'g1f3',pv:['g1f3'],score:cp(200)}
  const ended=analysisLayers(after(fen('pastor'),'h5f7'),result)
  assert.deepEqual(ended,{simple:'Jaque mate.',detail:'',score:null})
  const root=key(new Chess()), next=key(new Chess(after(standard,'g1f3')))
  const repeated=analysisLayers(standard,result,{historyKeys:Array(5).fill(root)})
  assert.match(repeated.simple,/quíntuple/)
  assert.equal(repeated.detail,'')
  assert.equal(repeated.score,null)
  const fifth=layers(standard,'g1f3',['g8f6'],cp(200),[...Array(4).fill(next),root])
  assert.match(fifth.simple,/quíntuple/)
  assert.doesNotMatch(fifth.detail,/2,00|Cf6/)
  const seventyFive=layers('4k3/8/8/8/8/8/8/R3K3 w - - 149 76','a1a2',['e8e7'],cp(200))
  assert.match(seventyFive.simple,/75 jugadas/)
  assert.doesNotMatch(seventyFive.detail,/2,00|Re7/)
  const final=layers('5k2/8/5K2/8/8/8/8/R7 w - - 149 76','a1a8',[],mate(1))
  assert.match(final.simple,/mate/)
  assert.doesNotMatch(final.simple,/tablas/)
})

test('Los datos dudosos no crean una recomendación, variante ni valoración ficticias',()=>{
  for(const [position,bestmove] of [['incorrecta','e2e4'],[standard,'e2e5'],[standard,'e2e4q'],
    [standard,null],[standard,'e7e5'],[fen('promocion'),'e7e8'],
    ['4k3/8/8/8/8/8/7P/4K3 w K - 0 1','e1g1'],['4k3/8/8/4P3/8/8/8/4K3 w - d6 0 1','e5d6']]) {
    const out=analysisLayers(position,{bestmove,score:cp(999)})
    assert.match(out.simple,/No se pudo comprobar/)
    assert.equal(out.detail,'')
    assert.equal(out.score,null)
  }
  for(const pv of [[],undefined,['d2d4'],['e2e4','a7a4'],['e2e4','e7e5','g1f3','b8c6','f1c4','f8c5','a1a8'],'e2e4']) {
    const out=analysisLayers(standard,{bestmove:'e2e4',pv,score:cp(320)})
    assert.match(out.simple,/e4.*peón de e2/)
    assert.equal(out.detail,'')
    assert.equal(out.score,null)
  }
  const mateWrong=layers(fen('pastor'),'h5f7',[],mate(-1))
  assert.equal(mateWrong.detail,'')
  assert.doesNotMatch(layers(standard,'e2e4',[],mate(1)).detail,/mate/)
  assert.doesNotMatch(layers(standard,'e2e4',[],mate(-1)).detail,/mate/)
})
