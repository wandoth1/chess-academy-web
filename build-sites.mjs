import {build} from 'esbuild'
import {mkdir,mkdtemp,readFile,readdir,writeFile,cp} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'

const root=fileURLToPath(new URL('.',import.meta.url))
const source=path.join(root,'dist')
export async function buildSites() {
  // Always start clean without ever deleting the developer's static build.
  const out=path.join(root,'outputs')
  await mkdir(out,{recursive:true})
  const directory=await mkdtemp(path.join(out,'sites-bundle-'))
  const client=path.join(directory,'client')
  const worker=path.join(directory,'server','index.js')
  await mkdir(client,{recursive:true})
  const names=new Map()
  function resolveFiles(text) {
    for(const [name,target] of names) text=text.replaceAll('./'+name,'./'+target)
    return text
  }
  // Only immutable assets get a cacheable URL. HTML, service worker,
  // offline list and all the room endpoints stay outside this set.
  for(const name of ['fonts/dm-sans.woff2','fonts/fraunces.woff2','knight.svg','landscape.svg','puzzles.json','bundle.css','spectator.css']) {
    const raw=await readFile(path.join(source,name))
    const content=name.endsWith('.css')?resolveFiles(raw.toString('utf8')):raw
    const target='asset-'+createHash('sha256').update(content).digest('hex').slice(0,20)+path.extname(name)
    names.set(name,target)
    await writeFile(path.join(client,target),content)
  }
  const options={absWorkingDir:root,bundle:true,format:'esm',target:'es2022',
    legalComments:'inline',charset:'utf8',minify:true}
  await build({...options,entryPoints:['server/sites-worker.mjs'],outfile:worker})
  // Flat names preserve the engine's URL relative to import.meta.url. Keep
  // Stockfish, Three, the guided tour and music off the critical JS path.
  const {metafile}=await build({...options,entryPoints:['dist/app.js','dist/credits.js','dist/spectator.js'],outdir:client,
    splitting:true,metafile:true,entryNames:'module-[hash]',chunkNames:'module-[hash]',
    plugins:[{name:'version-assets',setup(b){
      b.onLoad({filter:/[\\/](app|trainer-panel|view)\.js$/},async({path:file})=>({
        contents:resolveFiles(await readFile(file,'utf8')),loader:'js'
      }))
    }}]})
  for(const [file,out] of Object.entries(metafile.outputs))
    if(out.entryPoint) names.set(path.basename(out.entryPoint),path.basename(file))
  const files=['sw.js','manifest.webmanifest','academy-192.png','academy-512.png','home-castle.png','licenses',
    'fonts/dm-sans-OFL.txt','fonts/fraunces-OFL.txt','vendor/stockfish.js','vendor/stockfish.wasm','pieces']
  for(const name of files) await cp(path.join(source,name),path.join(client,name),{recursive:true})
  const page=resolveFiles(await readFile(path.join(source,'index.html'),'utf8'))
  await writeFile(path.join(client,'credits.html'),resolveFiles(await readFile(path.join(source,'credits.html'),'utf8')))
  await writeFile(path.join(client,'spectator.html'),resolveFiles(await readFile(path.join(source,'spectator.html'),'utf8')))
  await writeFile(path.join(client,'index.html'),page.replace('<head>',
    '<head>\n  <meta name="chess-rooms" content="sites">\n  <meta name="referrer" content="no-referrer">'))
  // One coherent offline edition, including the chunks of optional features.
  const resources=[],hash=createHash('sha256')
  for(const file of (await readdir(client,{recursive:true})).sort()) {
    const name=file.split(path.sep).join('/')
    if(!name.includes('.')) continue
    const content=await readFile(path.join(client,file))
    hash.update(name+'\0').update(content)
    if(name!=='sw.js') resources.push(name)
  }
  const edition=hash.digest('hex').slice(0,20)
  await writeFile(path.join(client,'offline-list.js'),
    'self.edition="'+edition+'"\nself.resources='+JSON.stringify(resources)+'\n')
  // The static asset router may answer before the Worker. Only list
  // fingerprinted paths, never the navigation or a service-worker file.
  await writeFile(path.join(client,'_headers'),['/asset-*','/module-*'].map(route=>
    route+'\n  Cache-Control: private, max-age=31536000, immutable\n').join(''))
  return {directory,client,worker,edition,resources}
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const {directory,edition,resources}=await buildSites()
  console.log(JSON.stringify({directory,edition,assets:resources.length}))
}
