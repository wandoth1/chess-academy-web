import {build} from 'esbuild'
import {fileURLToPath} from 'node:url'

const entry=fileURLToPath(new URL('./worker.mjs',import.meta.url))
const outfile=fileURLToPath(new URL('./dist/server/index.js',import.meta.url))
await build({entryPoints:[entry],outfile,bundle:true,format:'esm',platform:'neutral',
  mainFields:['module','main'],conditions:['workerd','worker','browser'],treeShaking:true,minify:true})
console.log('Adaptación de lectura compilada localmente.')
