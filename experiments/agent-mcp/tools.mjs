// The two chess tools, independent of the transport and of Node. `seat` is one
// already authorised place in one game; no argument can change it. Locally the
// launcher binds it to a pipe. A remote server would resolve it from the
// authenticated request before calling this.
import {McpServer} from '@modelcontextprotocol/server'
import * as z from 'zod'
import {limits} from './seat.mjs'

export function chessServer(seat) {
  const server=new McpServer({name:'chess-academy-seat',version:'0.1.0'},{instructions:
    'You play '+seat.color+' in one chess game. Read the position, then send one legal move in UCI '+
    'with the revision you read. The server decides legality, turn and result.'})
  const reply=data=>({content:[{type:'text',text:JSON.stringify(data)}]})
  server.registerTool('chess_position',{
    title:'Read your game',
    description:'Returns your colour, turn, revision, moves so far, FEN, result and, on your turn, the legal moves. '+
      'If it is not your turn you may wait for the opponent with wait_seconds (at most '+limits.wait+').',
    inputSchema:z.strictObject({wait_seconds:z.int().min(0).max(limits.wait).optional()}),
    annotations:{readOnlyHint:true,openWorldHint:false}
  },async(input,ctx)=>reply(await seat.position(input,ctx.mcpReq.signal)))
  server.registerTool('chess_move',{
    title:'Play a move',
    description:'Plays one move in UCI (e2e4, e7e8q) on the position with that revision. '+
      'accepted true: played. accepted false: not played, see reason. accepted null: unknown, read the position first.',
    inputSchema:z.strictObject({uci:z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/),revision:z.int().min(0)}),
    annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}
  },async input=>reply(await seat.move(input)))
  return server
}
