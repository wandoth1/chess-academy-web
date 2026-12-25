import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {Chess} from '../dist/vendor/chess.js'
import {standard} from '../dist/game.js'
import {masterGames,explorePosition,searchOpenings} from '../dist/explorer.js'
import {explorerStudy,findGames,local} from '../dist/explorer-study.js'
import {explorerContent,explorerList} from '../dist/explorer-view.js'

function after(moves) {
  const b=new Chess()
  for(const uci of moves)b.move({from:uci.slice(0,2),to:uci.slice(2,4),promotion:uci[4]})
  return b.fen()
}
test('El catálogo muestra todas las líneas y cada selección llega a la posición indicada',()=>{
  const catalog=searchOpenings('',100)
  assert.ok(catalog.length>60)
  assert.equal(explorerList('openings').match(/data-x-line=/g).length,catalog.length)
  const study=explorerStudy(masterGames)
  for(const opening of catalog) {
    study.pickOpening(opening.moves)
    const s=study.read()
    assert.equal(s.info.fen,after(opening.moves),opening.name)
    assert.deepEqual(s.info.moves,opening.moves)
    assert.ok(explorerContent(s,explorePosition(s.info.fen)).includes('x-score'))
  }
})

test('Continuaciones de la biblioteca, no estimaciones de fuerza. Enlaces al mismo turno y tablero',()=>{
  const study=explorerStudy(masterGames)
  const s=study.read(),position=explorePosition(standard)
  assert.equal(position.total,masterGames.length)
  const data={...position,lessonId:'x',puzzleId:'y'}
  const html=explorerContent(s,data)
  assert.match(html,/La frecuencia no mide la calidad/)
  assert.match(html,/Victorias blancas \/ Tablas \/ Victorias negras/)
  assert.doesNotMatch(html,/data-x="lesson"|data-x="puzzle"/)
  assert.match(explorerContent(s,data,{onLesson(){},onPuzzle(){}}),/data-x="lesson"[\s\S]*data-x="puzzle"/)
  for(const row of position.moves) {
    assert.equal(row.white+row.draws+row.black,row.count)
    assert.ok(html.includes('data-x-uci="'+row.uci+'"'))
  }
  study.move('e2e4')
  const board=study.read().info.fen
  const hits=explorePosition(board).games
  assert.ok(hits.length)
  for(const hit of hits) {
    study.selectGame(hit.gameId,hit.ply)
    assert.equal(study.read().info.fen.split(' ').slice(0,4).join(' '),board.split(' ').slice(0,4).join(' '))
  }
})

test('Al retroceder y variar no se altera la partida histórica ni se publica el futuro en la posición',()=>{
  const game=masterGames[0]
  const original=game.moves.slice()
  const study=explorerStudy(masterGames,{tab:'games',gameId:game.id,ply:3})
  const base=study.read()
  assert.equal(base.info.fen,after(original.slice(0,3)))
  assert.deepEqual(base.info.moves,original.slice(0,3))
  const different=base.legal.find(m=>m.lan!==original[3]).lan
  assert.equal(study.move(different),false)
  study.branch()
  assert.equal(study.read().info.fen,base.info.fen)
  assert.ok(study.move(different))
  assert.equal(study.read().info.moves.at(-1),different)
  study.travel(2)
  assert.equal(study.read().info.fen,after(original.slice(0,2)))
  study.travel(4)
  assert.equal(study.read().info.fen,after([...original.slice(0,3),different]))
  const back=study.read().back
  study.selectGame(back.id,back.ply)
  assert.deepEqual(study.read().info,base.info)
  study.travel(4)
  assert.equal(study.read().info.fen,after(original.slice(0,4)))
  assert.deepEqual(game.moves,original)
})

test('Una posición libre conserva turno, numeración negra y promociones. No se mueve después del mate',()=>{
  const study=explorerStudy(masterGames,{fen:'7k/8/8/8/8/8/p7/7K b - - 0 42'})
  assert.equal(study.move('a2a1'),false)
  for(const promotion of ['n','r','q','b']) {
    study.travel(0)
    assert.ok(study.move('a2a1'+promotion))
    const result=study.read()
    assert.match(result.frame.label,/^42… a1=/)
    assert.equal(result.board.get('a1').type,promotion)
    assert.equal(result.board.turn(),'w')
  }
  study.pickOpening(['f2f3','e7e5','g2g4','d8h4'])
  assert.equal(study.read().terminal,'checkmate')
  assert.equal(study.move('a2a3'),false)
  study.pickOpening([])
  assert.equal(study.read().info.fen,standard)
})

test('Buscar por jugador admite tildes y año. La lista para adivinar no revela título, jugada ni resultado',()=>{
  assert.equal(findGames(masterGames,'polgar 2002')[0].year,2002)
  assert.equal(findGames(masterGames,'CARLSEN Caruana')[0].year,2018)
  const trick={...masterGames[0],title:['Zugzwang secreto','Secret zugzwang']}
  assert.equal(findGames([trick],'secreto').length,1)
  assert.equal(findGames([trick],'secreto',true).length,0)
  const list=explorerList('guess')
  assert.doesNotMatch(list,/data-x-ply|data-x-uci|1\/2-1\/2|1-0|0-1/)
  assert.ok(list.includes('Paul Morphy')&&list.includes('1858'))
})

test('Cada momento admite otra jugada legal sin penalizar, dos pistas y la continuación histórica exacta',()=>{
  const study=explorerStudy(masterGames)
  for(const game of masterGames) {
    for(const task of game.moments) {
      study.selectGuess(game.id,task.ply)
      const target=game.moves[task.ply],before=study.read()
      assert.equal(before.info.guessing,true)
      assert.equal(before.info.ply,task.ply)
      assert.deepEqual(before.info.moves,game.moves.slice(0,task.ply))
      assert.equal(before.answer,'')
      assert.doesNotMatch(explorerContent(before),/data-x-ply|data-x-uci|href=|x-score/)
      const another=before.legal.find(m=>m.lan!==target)
      if(another) {
        assert.ok(study.move(another.lan))
        assert.deepEqual(study.read().info,before.info)
        assert.match(explorerContent(study.read()),/es legal/)
      }
      study.hint()
      assert.ok(study.read().hint)
      assert.equal(study.read().mark,'')
      study.hint()
      assert.equal(study.read().mark,target.slice(0,2))
      assert.ok(study.move(target))
      const answer=study.read()
      assert.equal(answer.answer,'matched')
      assert.equal(answer.info.guessing,false)
      assert.equal(answer.info.moves.at(-1),target)
      assert.equal(answer.info.ply,task.ply+1)
      assert.equal(answer.frame.fen,after(game.moves.slice(0,task.ply+1)))
      assert.equal(study.move(target),false)
      study.travel(before.moment)
      assert.equal(study.read().hints,0)
      study.solve()
      assert.equal(study.read().answer,'shown')
      assert.deepEqual(study.read().info,answer.info)
    }
  }
})

test('Datos de texto escapados y enlaces solo a fuentes públicas https',()=>{
  const study=explorerStudy(masterGames,{tab:'games'})
  const game={...masterGames[0],event:'<b>Ejemplo</b>',source:'javascript:alert(1)'}
  const html=explorerContent({...study.read(),game})
  assert.doesNotMatch(html,/href=|<b>Ejemplo/)
  assert.match(html,/&lt;b&gt;Ejemplo/)
  assert.match(explorerContent(study.read()),/rel="noopener noreferrer"/)
  const marker={...masterGames[0].moments[0],question:['<x>','<x>']}
  study.change('guess')
  assert.match(explorerContent({...study.read(),task:marker}),/&lt;x&gt;/)
  assert.ok(local(marker.question))
})

test('El explorador traduce el contenido al inglés sin alterar el identificador de partida',async t=>{
  const saved=Object.getOwnPropertyDescriptor(globalThis,'location')
  Object.defineProperty(globalThis,'location',{value:new URL('https://academy.example/?lang=en'),configurable:true})
  const hooks=registerHooks({
    resolve(specifier,context,next) {
      const result=next(specifier,context)
      if(context.parentURL?.endsWith('?explorer-en')&&specifier.startsWith('./'))
        return {...result,url:result.url+'?explorer-en'}
      return result
    }
  })
  t.after(()=>{
    hooks.deregister()
    if(saved)Object.defineProperty(globalThis,'location',saved)
    else delete globalThis.location
  })
  const {explorerContent:view}=await import('../dist/explorer-view.js?explorer-en')
  const {explorerStudy:study}=await import('../dist/explorer-study.js?explorer-en')
  const {searchOpenings:search}=await import('../dist/explorer.js?explorer-en')
  const catalog=search('',100)
  assert.equal(new Set(catalog.map(o=>o.name)).size,catalog.length)
  for(const [moves,label] of [['e2e4','1.e4'],['e2e4 e7e5','1.e4 e5'],['d2d4','1.d4'],['d2d4 d7d5','1.d4 d5']]) {
    const opening=catalog.find(o=>o.moves.join(' ')===moves)
    assert.ok(opening.name.includes(label),opening.name)
  }
  const game=study(masterGames,{tab:'guess'})
  assert.match(view(game.read()),/Play as Paul Morphy[\s\S]*Get a hint[\s\S]*Show move/)
  game.solve()
  assert.match(view(game.read()),/Game move[\s\S]*Next moment/)
  assert.equal(game.read().info.gameId,masterGames[0].id)
})
