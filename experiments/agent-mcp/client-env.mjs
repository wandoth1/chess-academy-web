// What a client program started by this experiment may inherit: enough to run
// and find its own settings. No tokens, keys or session variables.
const allowed=new Set(['path','pathext','systemroot','systemdrive','windir','comspec','temp','tmp','tmpdir',
  'userprofile','username','homedrive','homepath','home','appdata','localappdata','programdata','programfiles',
  'programfiles(x86)','commonprogramfiles','number_of_processors','processor_architecture','os','lang','lc_all',
  'codex_home','claude_config_dir'])

export function clientEnv(extra={},source=process.env) {
  // Windows ignores case in names: what is given replaces whatever it is called.
  const own=new Set(Object.keys(extra).map(name=>name.toLowerCase()))
  return {...Object.fromEntries(Object.entries(source).filter(([name])=>
    allowed.has(name.toLowerCase()) && !own.has(name.toLowerCase()))),...extra}
}
