import { Chess } from './vendor/chess.js'
import { automaticEnd, endings, key, lookup, sanEs, sides } from './game.js'

const san=m=>sanEs(m.san)
const king=(b,color)=>b.findPiece({type:'k',color})[0]
const side=m=>'las '+sides[m.color]
const mate=m=>m.san.endsWith('#')

// El tablero puede demostrar un mate, pero no quién movió antes. Reconstruimos
// los tres últimos turnos de la vista actual, sin fiarnos de los rótulos del chat.
function position(c) {
  if(c?.mode!=='play'||c.locked||!c.fen||!['w','b'].includes(c.color)) return
  const moves=c.moves??[], frames=c.frames??[]
  const keys=c.historyKeys??[]
  const start=Math.max(0,moves.length-3)
  if(moves.length && frames.length!==moves.length+1) return
  const b=new Chess(frames[start]?.fen??c.fen)
  const recent=[]
  for(let i=start;i<moves.length;i++) {
    if(automaticEnd(b,keys.slice(0,i+1)) || (keys[i] && keys[i]!==key(b))) return
    const m=lookup(b,moves[i])
    if(!m) return
    b.move(m)
    if(b.fen()!==frames[i+1]?.fen) return
    recent.push(m)
  }
  if(b.fen()!==c.fen || (keys[moves.length] && keys[moves.length]!==key(b))) return
  const end=automaticEnd(b,keys)
  const past=end==='checkmate'
  const finish=past?recent.at(-1):!end && !c.over && b.moves({verbose:true}).find(mate)
  const facts=['El alumno lleva las '+sides[c.color]+'.']
  if(recent.length) facts.push('La secuencia más reciente fue '+recent.map(m=>san(m)+' ('+sides[m.color]+')').join(', ')+'.')
  if(end) facts.push(endings[end]+(past?' Ganan las '+sides[b.turn()==='w'?'b':'w']+'.':''))
  else if(c.over) facts.push('Partida terminada.')
  else facts.push('Mueven las '+sides[b.turn()]+'.'+(b.inCheck()?' Hay jaque.':''))
  if(!finish) return {facts}
  const played=past?recent.slice(0,-1):recent
  const defense=played.at(-1), setup=played.at(-2)
  const result=new Chess(finish.after), target=finish.to
  const k=king(result,result.turn())
  const won=c.color===finish.color
  const bishop=result.attackers(target,finish.color).find(s=>result.get(s).type==='b')
  const pastor=finish.piece==='q' && finish.captured==='p' && bishop &&
    ((target==='f7'&&k==='e8') || (target==='f2'&&k==='e1'))
  const reason=pastor?'Es el mate del pastor. El alfil de '+bishop+' protege a la dama en '+target+
    '. El rey de '+k+' no puede capturarla ni escapar.':'El rey de '+k+' queda en jaque sin ninguna respuesta legal.'
  facts.push('Las '+sides[finish.color]+' '+(past?'dieron':'pueden dar')+' mate con '+san(finish)+'. '+reason)
  const summary={facts,past,won,finish,setup,defense,pastor,reason,bishop,target,k}
  if(!defense) return summary
  const beforeMate=new Chess(finish.before)
  const attacks=pastor && beforeMate.attackers(finish.from,defense.color).includes(defense.to)
  const mistake=(attacks?san(defense)+' atacó a la dama en '+finish.from+', pero dejó libre su camino hasta '+target:
    san(defense)+' permitió '+san(finish))+'.'
  const previous=new Chess(defense.before)
  let preparation=''
  if(pastor && setup) {
    const attackers=previous.attackers(target,finish.color)
    if(attackers.includes(finish.from) && attackers.includes(bishop) && [finish.from,bishop].includes(setup.to))
      preparation='La dama de '+finish.from+' y el alfil de '+bishop+' ya apuntaban juntos a '+target+'.'
  }
  const history=keys.slice(0,moves.length-(past?1:0))
  const alternative=tryDefense(previous,history,defense,finish,pastor)
  facts.push(mistake)
  if(preparation) facts.push('Antes de '+san(defense)+', '+preparation[0].toLowerCase()+preparation.slice(1))
  if(alternative) facts.push(alternative.text+(alternative.plan?' '+alternative.plan:''))
  const gPawn=pastor && checkPawn(previous,history,finish)
  if(gPawn) facts.push(gPawn.text)
  return {...summary,mistake,preparation,alternative,gPawn}
}

// Cada ejemplo parte de la posición en que el defensor aún podía elegir.
// Evitar un mate en una no certifica que sea la mejor jugada.
function variation(history,m) {
  const board=new Chess(m.after)
  if(!automaticEnd(board,[...history,key(board)])) return board
}
function tryDefense(b,history,played,finish,pastor) {
  const black=played.color==='b'
  const choices=pastor ? (black?['d8e7','d8f6','g8f6','g7g6']:['d1e2','d1f3','g1f3','g2g3']) :
    (black?['e7e5','d7d5','g8f6','b8c6']:['e2e4','d2d4','g1f3','b1c3'])
  const legal=b.moves({verbose:true})
  const preferred=choices.map(uci=>legal.find(m=>m.lan===uci)).filter(Boolean)
  for(const m of [...new Set([...preferred,...legal])]) {
    if(m.lan===played.lan) continue
    const board=variation(history,m)
    if(!board || board.moves().some(s=>s.endsWith('#'))) continue
    const protects=pastor && board.attackers(finish.to,m.color).includes(m.to)
    const text='En vez de '+san(played)+', '+side(m)+' podían jugar '+san(m)+
      (protects?' para cubrir '+finish.to:'')+'.'
    const repeat=lookup(board,finish.lan)
    let reply=''
    if(repeat) {
      const after=variation([...history,key(board)],repeat)
      const take=after?.moves({verbose:true}).find(r=>r.to===finish.to && r.captured)
      if(take) reply='Tras '+san(repeat)+', '+side(take)+' pueden responder con '+san(take)+' y capturar '+
        (finish.piece==='q'?'la dama.':'la pieza que llegó a '+finish.to+'.')
    }
    const quiet=board.moves({verbose:true}).find(r=>r.lan===(black?'g1f3':'g8f6'))
    let plan=''
    if(quiet && !quiet.captured && !board.isAttacked(quiet.to,m.color)) {
      const next=variation([...history,key(board)],quiet)
      const center=black?'e5':'e4'
      if(next && !next.moves().some(s=>s.endsWith('#')) && next.attackers(center,quiet.color).includes(quiet.to))
        plan='Una opción para '+side(quiet)+' tras '+san(m)+' es '+san(quiet)+'. El caballo sale de '+quiet.from+' y controla '+center+'.'
    }
    return {move:san(m),intro:text,text:text+' '+(reply||'Así evitan el mate inmediato.'),reply,plan,
      quiet:plan && san(quiet),repeat:repeat && san(repeat)}
  }
}

function checkPawn(b,history,finish) {
  const black=b.turn()==='b'
  const push=lookup(b,black?'g7g6':'g2g3')
  if(!push || finish.from!==(black?'h5':'h4')) return
  const next=variation(history,push)
  if(!next || next.moves().some(s=>s.endsWith('#')) || lookup(next,finish.lan)) return
  const capture=lookup(next,finish.from+(black?'e5':'e4'))
  if(capture?.captured!=='p'||!capture.san.endsWith('+')) return
  const after=variation([...history,key(next)],capture)
  if(!after) return
  const take=after.moves({verbose:true}).find(m=>m.to===capture.to && m.captured==='q')
  const start='El avance '+san(push)+' corta la diagonal hacia '+finish.to+'.'
  const home=black?'b8':'b1'
  const pawn=black?'c5':'c4'
  const has=(sq,type)=>b.get(sq)?.color===b.turn() && b.get(sq).type===type
  const extra=!take && has(home,'n') && has(pawn,'p')?
    ' En tu partida hay un peón en '+pawn+' y el caballo de '+home+' no defiende '+capture.to+'.':''
  const detail=take?'Tras '+san(capture)+', '+side(take)+' pueden capturar la dama con '+san(take)+
    ' desde '+take.from+'.':'Pero permite '+san(capture)+' y no hay recaptura legal en '+capture.to+'.'
  return {move:san(push),text:start+' '+detail+extra}
}

function review(c) {
  try { return position(c) } catch { return undefined }
}

export function observations(c) {
  return review(c)?.facts??[]
}

export function reflection(c) {
  return observations(c).join(' ')
}

const quality='¿Fue buena mi jugada?'
const improve='¿Qué pude hacer mejor?'
const defend='¿Cómo se podía evitar?'
const follow='¿Y después?'
const ending='¿Cómo terminó?'
const response=(text,part,suggestions,squares=[])=>({text,topic:'review-'+part,suggestions,squares})

export function reviewAnswer(q,c,prev) {
  if(c.mode!=='play' || c.locked || /\b(nivel|dificultad|stockfish|motor|analiza)\b/.test(q)) return
  const prior=prev?.topic?.startsWith('review-')?prev.topic.slice(7):''
  const reacts=/\b(facil|facilisimo|regalado|regalo|dejo hecho|dejado hecho|en bandeja|se ha dejado|se dejo|me lo ha puesto|me lo puso)\b/.test(q)
  const pastor=/\bpastor\b/.test(q)
  const defense=/como (?:lo |se |me |podria |podia |puedo |debi |debia )*(?:haber |haberse )?(?:evit|defend|defien|para)|alternativa|que (?:podian|podria|podia|debia) (?:hacer|jugar) (?:mi rival|el rival|las negras|las blancas)|que debio/.test(q)
  const advice=/pude (?:haber )?hecho mejor|pude hacer mejor|podria (?:haber )?(?:hecho|hacer) mejor|mejorar|que cambiarias|que (?:debi|debia|deberia) (?:haber )?(?:jugado|jugar|hacer|hecho)|consejo|que me recomiendas|mi (?:decision|jugada) anterior/.test(q)
  const grade=/\b(buena|mala|bien|mal|acierto|error|correcta|correcto|fallo|falla|equivoque|falle)\b/.test(q)
  const asksOther=/mi rival|el rival|oponente|maquina|contrario|bot/.test(q) ||
    (c.color==='w'?/\bnegras\b/:/\bblancas\b/).test(q)
  const reply=prior && /^(?:y )?(?:por ?que|y que|despues|luego|como sigo|como sigue|como seguiria|que sigue|como|que haria|que hago|como seria|no entiendo|no lo entiendo|no se|explicame|si|no|vale|sigue|cuentame mas|que pasa despues|que pasaria)$/.test(q)
  const explicit=grade && q.match(/\b(?:[a-h][1-8][a-h][1-8][qrbn]?|[dtacr]?[a-h1-8]?x?[a-h][1-8])\b/g)
  const line=explicit?.[0]??q.match(/^(?:y |que (?:pasaria|pasa) |por que (?:no )?)?(?:si )?(?:juega |juegan |jugara |jugaban |juego |hago |como seguir tras )?([dtacr]?x?[a-h][1-8])[+#]?$/)?.[1]
  if(!(reacts || pastor || defense || advice || grade || prior || asksOther || (line && c.over))) return
  const r=review(c)
  if(!r?.finish || !r.defense) return
  const {past,won,finish,setup,alternative:alt,reason,mistake,target,bishop,gPawn}=r
  if(!past && !(r.pastor && (reacts || pastor || prior || defense || explicit))) return
  if(pastor && !r.pastor && !reacts) return
  const markers=r.pastor?[target,bishop,r.k]:[target,r.k]
  const gQuestion=gPawn?'¿Y si '+gPawn.move+'?':null
  const continuation=alt?.plan?'¿Cómo seguir tras '+alt.move+'?':null
  const deeper=[gQuestion,continuation,improve,quality].filter(Boolean).slice(0,3)
  const names=m=>line && line===m?.replace(/[+#]$/,'').toLowerCase()
  if(explicit?.length>1) return response('¿Qué jugada de las dos quieres revisar primero?','detail',[quality,improve])
  const asksDefense=(names(san(r.defense))||line===r.defense.lan) ||
    q.split(' ').includes(san(r.defense).toLowerCase()) && /^(?:por que|que fallo|explicame|no entiendo)/.test(q)
  if(asksDefense) return response(mistake+(alt?' '+alt.text:''),'defense',deeper)
  if(gPawn && (prior || past) && names(gPawn.move))
    return response(gPawn.text,'pawn',[defend,continuation,quality].filter(Boolean))
  if(alt?.reply && ['improve','defense','reply','plan'].includes(prior) &&
      names(alt.repeat) && (!explicit || /\b(seria|tras|entonces|defensa|variante|si|ahi)\b/.test(q))) {
    return response('Con '+alt.move+' la misma entrada ya no da mate. '+alt.reply,'defense',deeper)
  }
  if(explicit && !names(alt?.move)) {
    if(names(san(finish))||line===finish.lan) return response(
      san(finish)+(past?' dio':' da')+' mate. '+reason,'mate',[improve,defend],markers)
    if(!past) return
    const index=c.frames.findLastIndex((f,i)=>i>0 && (names(f.es) || line===c.moves[i-1]))
    if(index<1) return response('No identifico esa jugada en la partida. Vuelve a la posición donde la estás pensando y la estudiamos allí.','detail',[defend,improve])
    const frame=c.frames[index]
    const choice={fen:c.frames[index-1].fen,move:c.moves[index-1],historyKeys:c.historyKeys.slice(0,index),
      opponent:frame.color!==c.color,prefix:'Las '+sides[frame.color]+' jugaron '+frame.es+'. '}
    return {calculate:choice,choice,prefix:choice.prefix,suggestions:[improve,defend]}
  }
  if(alt?.plan && (q.startsWith('como seguir tras ') && names(alt.move) ||
      prior==='defense' && names(alt.quiet) ||
      reply && prior==='defense' && !/por ?que/.test(q)))
    return response(alt.plan+' ¿Qué otra pieza podrías desarrollar después?','plan',[gQuestion,quality,improve].filter(Boolean))
  if(r.pastor && prior && /^(?:el |un |es el )?alfil(?: (?:de |en )?[a-h][1-8])?$/.test(q))
    return response('La clave es el alfil de '+bishop+'. Desde allí protege a la dama cuando llega a '+target+'.','mate',[defend,improve],markers)
  if(reply && prior==='defense' && alt?.reply)
    return response(alt.reply+(alt.repeat.endsWith('+')?' El signo + indica jaque. El signo # indica mate.':''),'reply',deeper)
  if(alt?.reply && reply && prior==='improve')
    return response('Con '+alt.move+' la misma entrada ya no da mate. '+alt.reply,'defense',deeper)
  if(reply && prior==='pawn' && alt)
    return response('Otra forma de responder era proteger el punto de entrada. '+alt.text,'defense',deeper)
  if(defense || names(alt?.move) || (reply && ['improve','mate','reply','error','plan'].includes(prior))) {
    if(!alt) return
    return response(alt.text+(alt.plan?' ¿Cómo seguirías con '+side(finish)+'?':''),'defense',deeper)
  }
  if(reacts || (pastor && !defense) || (reply && prior==='reaction')) {
    if(reply && prior==='reaction' && alt && !/por ?que/.test(q)) return response(alt.text,'defense',deeper)
    const start=won?(past?'Aprovechaste la oportunidad con ':'Tienes mate en una con '):
      (past?'Tu rival dio mate con ':'Tu rival tiene mate en una con ')
    const easy=won && reacts?'Sí, tu rival te dejó el mate en una. '+(past?'Lo viste y jugaste ':'Puedes rematar con '):start
    const more=past?[defend,improve,quality]:[defend,gQuestion,'¿Por qué es mate?'].filter(Boolean)
    return response(easy+san(finish)+'. '+(mistake.includes(san(finish))?'':mistake+' ')+reason,'reaction',more,past?markers:[finish.from,target,bishop].filter(Boolean))
  }
  if(!past) return
  if(advice && !asksOther) {
    if(won && setup) {
      const idea='Mantendría '+san(finish)+'. Vuelve a tu jugada anterior, '+san(setup)+', y ponte en el lugar de tu rival. '+
        (r.preparation?r.preparation+' ':'')
      const lesson=alt?alt.intro+(alt.reply?' ¿Seguiría siendo mate la misma jugada?':' ¿Qué harías ante esa defensa?'):
        'Antes de dar por hecho el mate, busca los jaques y las capturas del rival.'
      return response(idea+lesson,'improve',[follow,defend,quality])
    }
    if(!won && alt) return response('Antes de mover, busca los jaques del rival. '+mistake+' '+
      (mistake.includes(san(finish))?'':'Así llegó '+san(finish)+'. ')+alt.text,'defense',deeper)
    if(won && alt) return response('El remate '+san(finish)+' ya daba mate. Estudia cómo cambiaría el ataque con otra defensa. '+alt.text,'defense',deeper)
    return
  }
  if(grade || (asksOther && /que (?:hizo|jugo)/.test(q))) {
    if(won!==asksOther) {
      const start=asksOther?'Tu rival dio mate con ':/\b(mala|mal|error|fallo|equivoque|falle)\b/.test(q)?'Acertaste. Diste mate con ':'Sí. Diste mate con '
      return response(start+san(finish)+'. '+reason,'mate',[improve,defend,ending],markers)
    }
    return response(mistake+(mistake.includes(san(finish))?'':' '+(won?'Diste':'Tu rival dio')+' mate con '+san(finish)+'.')+
      (alt?' Había una forma de evitar ese mate inmediato.':''),'error',[defend,improve,ending],markers)
  }
}
