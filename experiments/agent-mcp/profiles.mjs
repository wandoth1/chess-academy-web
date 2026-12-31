// The clients do not run on the user's profile. Each kind gets a folder of its
// own that stands for the user's folder: settings, instructions, memories,
// history and sign-in are looked for and written there. It is NOT a sandbox: a
// program can still open any path by its full name.
import {mkdir} from 'node:fs/promises'
import {homedir} from 'node:os'
import path from 'node:path'

export const defaultRoot=path.join(homedir(),'.chess-agent-profiles')

export function profileEnv(root,kind) {
  const home=path.join(root,kind)
  return {USERPROFILE:home,HOME:home,HOMEDRIVE:path.parse(home).root.replace(/[\\/]$/,''),
    HOMEPATH:home.slice(path.parse(home).root.length-1),
    APPDATA:path.join(home,'AppData','Roaming'),LOCALAPPDATA:path.join(home,'AppData','Local'),
    CODEX_HOME:path.join(home,'.codex'),CLAUDE_CONFIG_DIR:path.join(home,'.claude'),
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1',DISABLE_TELEMETRY:'1',DISABLE_AUTOUPDATER:'1',ENABLE_CLAUDEAI_MCP_SERVERS:'false'}
}

export async function makeProfile(root,kind) {
  const env=profileEnv(root,kind)
  for(const folder of [env.APPDATA,env.LOCALAPPDATA,env.CODEX_HOME,env.CLAUDE_CONFIG_DIR])
    await mkdir(folder,{recursive:true})
  return env
}
