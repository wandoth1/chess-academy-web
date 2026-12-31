// The USER runs this to sign a client in to the folder the experiment uses.
//   node profile-login.mjs codex|claude [--profiles DIR]
import './clean-start.mjs'
import {spawn} from 'node:child_process'
import path from 'node:path'
import {parseArgs} from 'node:util'
import {clientEnv} from './client-env.mjs'
import {program} from './commands.mjs'
import {defaultRoot,makeProfile} from './profiles.mjs'

const {values,positionals}=parseArgs({allowPositionals:true,options:{profiles:{type:'string',default:defaultRoot}}})
const kind=positionals[0]
if(kind!=='codex' && kind!=='claude') throw Error('Indica codex o claude')
const env=await makeProfile(path.resolve(values.profiles),kind)
const [file,first]=program(kind)
console.log('Si se abre un navegador vacío o que no es el tuyo de siempre, ciérralo y pega en el habitual la dirección que aparezca aquí.')
spawn(file,[...first,...(kind==='codex'?['login']:['auth','login'])],{env:clientEnv(env),cwd:env.USERPROFILE,stdio:'inherit'})
  .on('close',code=>process.exitCode=code??1)
