// How each installed client is started for one turn.
import {execFileSync} from 'node:child_process'
import {existsSync} from 'node:fs'
import path from 'node:path'

export const prompt='You are playing one chess game through the tools chess_position and chess_move. '+
  'Read your position, choose a good legal move and play it with the revision you read. '+
  'If accepted is not true, read the position again before deciding. Play exactly one move, '+
  'then answer only with that move and stop.'
const tools=['mcp__chess__chess_position','mcp__chess__chess_move']

export function program(kind) {
  if(kind==='claude') return ['claude',[]]
  const found=execFileSync(process.platform==='win32'?'where.exe':'which',['codex'],{encoding:'utf8'}).split(/\r?\n/)[0]
  const script=path.join(path.dirname(found),'node_modules/@openai/codex/bin/codex.js')
  return existsSync(script)?[process.execPath,[script]]:[found,[]]
}

export function command(kind,connection,cwd,{model='haiku',extra=[],text=prompt}={}) {
  const [file,first]=program(kind)
  if(kind==='claude') return [file,[...first,'-p',text,'--model',model,
    '--mcp-config',connection.config,'--strict-mcp-config','--tools','','--allowedTools',tools.join(','),
    '--setting-sources','','--disable-slash-commands','--no-session-persistence','--output-format','json',...extra]]
  return [file,[...first,'exec','--ignore-user-config','--ignore-rules','--ephemeral','--skip-git-repo-check',
    '--sandbox','read-only',
    // Leave the model nothing to act with but the two chess tools.
    ...['apps','multi_agent','plugins','shell_tool','unified_exec','view_image','browser_use','computer_use',
      'in_app_browser','image_generation','hooks','multi_agent_v2','goals','sleep_tool','tool_suggest','skill_search'].flatMap(feature=>['--disable',feature]),
    '-c','agents.enabled=false',
    // The catalogue of the user's skills is sent from their real folder otherwise.
    '-c','skills.include_instructions=false',
    '-c','web_search="disabled"',
    '--json','-C',cwd,
    '-c','mcp_servers.chess.command='+JSON.stringify(connection.command),
    '-c','mcp_servers.chess.args='+JSON.stringify(connection.args),
    '-c','mcp_servers.chess.default_tools_approval_mode="approve"',...extra,text]]
}
