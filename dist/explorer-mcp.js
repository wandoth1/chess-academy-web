// Optional, read-only catalogue. Never give the assistant the study
// controller, a puzzle record or an answer key. Only the academy supplies
// the FEN, after checking the version and the visible board.
import { Chess } from './vendor/chess.js';
import { automaticEnd, standard, traceLine } from './game.js';
import { tr, themeLabel } from './language.js';
import { findGames, local } from './explorer-study.js';

const limit = 12, libraryLimit = 24;

function summary({id, title, white, black, event, year, result, source}) {
  const game = {id, title:local(title), white, black, event, year, result};
  // Bibliography only. Never fetch the URL.
  try {
    const url = new URL(source);
    if (url.protocol === 'https:' && !url.username && !url.password) game.source = url.href;
  } catch {}
  return game;
}

function score(game) {
  if (!game) throw new Error(tr('Partida desconocida. Busca el id en library.', 'Unknown game. Look up its id in library.'));
  const {san} = traceLine({fen:standard}, game.moves);
  return {
    ...summary(game), intro:local(game.intro), moves:game.moves.slice(), san,
    moments:game.moments.map(({ply, question, note}) => ({
      ply, question:local(question), note:local(note), uci:game.moves[ply], san:san[ply]
    })),
    guide:tr('ply cuenta las medias jugadas anteriores. La jugada histórica sirve de referencia y puede haber otras buenas.',
      'ply counts half-moves already played. The historical move is a reference and other moves may also be good.')
  };
}

function related({explorePosition,trainingMatches,masterGames}, state) {
  const {fen} = state;
  const {name,eco,plan,total,moves,games} = explorePosition(fen);
  const {lessons,puzzles} = trainingMatches(fen);
  const board = new Chess(fen);
  const keys = state.view?.moves?.length
    ? traceLine({fen:state.view.startFen || standard},state.view.moves).keys : state.historyKeys;
  const terminal = automaticEnd(board,keys) || (state.over ? 'claimedDraw' : null);
  const legal = new Map(terminal ? [] : board.moves({verbose:true}).map(m => [m.lan,m.san]));
  const byId = new Map(masterGames.map(g => [g.id,g]));
  return {
    fen, turn:board.turn(), terminal, name, eco, plan,
    scope:tr('Solo partidas de la biblioteca local. Se cuenta la primera continuación de cada partida. Cero indica una línea del catálogo sin ejemplo. Los resultados son históricos y no evalúan la jugada.',
      'Local library only. Each game counts at its first continuation. Zero means a catalogue line without a game example. Historical results do not evaluate move quality.'),
    total,
    moves:moves.filter(m => legal.has(m.uci)).map(({uci,count,white,draws,black,name}) =>
      ({uci,san:legal.get(uci),count,white,draws,black,name})),
    games:games.slice(0,libraryLimit).map(({gameId,ply}) => ({
      gameId,ply,title:byId.has(gameId) ? local(byId.get(gameId).title) : undefined
    })),
    lessons:lessons.slice(0,limit).map(({id,title,stage,step}) => ({id,title,stage,step})),
    puzzles:puzzles.slice(0,limit).map(({id,theme,rating,step}) => ({id,theme:themeLabel(theme),rating,step})),
    matches:{games:games.length,lessons:lessons.length,puzzles:puzzles.length}
  };
}

export function lookupCatalogue(data, state, {explore, query = ''}) {
  const {version,mode} = state;
  const context = {version,mode,explore};
  const text = query.trim();
  switch (explore) {
    case 'library': {
      const results = findGames(data.masterGames,text);
      return {...context,total:results.length,games:results.slice(0,libraryLimit).map(summary)};
    }
    case 'game':
      return {...context,game:score(data.masterGames.find(g => g.id === text))};
    case 'openings': {
      const results = data.searchOpenings(text,limit+1);
      const openings = results.slice(0,limit).map(({id,name,eco,moves,plan}) =>
        ({id,name,eco,plan,moves:moves.slice(),san:traceLine({fen:standard},moves).san}));
      return {...context,more:results.length>limit,openings};
    }
    case 'position':
      return {...context,...related(data,state)};
    default:
      throw new Error(tr('Consulta desconocida.', 'Unknown lookup.'));
  }
}
