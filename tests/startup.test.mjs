import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pieceArt} from '../dist/piece-art.js'

const root=new URL('../dist/',import.meta.url)
const read=file=>readFileSync(new URL(file,root),'utf8')
const page=read('index.html')

test('La primera vista carga una única hoja con la cascada original',()=>{
  const styles=[...page.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*>/g)]
  assert.equal(styles.length,1)
  assert.match(styles[0][0],/href="\.\/bundle\.css"/)
  const css=read('bundle.css')
  const sheets=['style.css','gallery.css','study.css','trainer.css','tour.css','tour-chess.css','tour-shell.css','rooms.css','music.css','explorer.css']
  assert.equal(css.slice(css.indexOf('\n')+1),sheets.map(read).join('\n'))
  assert.doesNotMatch(css,/@import\b/i)
})

test('Las doce piezas 2D conservan los SVG originales sin peticiones individuales',()=>{
  assert.match(page,/img-src [^;]*data:/)
  assert.equal(Object.keys(pieceArt).length,12)
  for(const color of 'wb') for(const type of 'PNBRQK') {
    const key=color+type
    const prefix='data:image/svg+xml;base64,'
    assert.ok(pieceArt[key].startsWith(prefix))
    const svg=Buffer.from(pieceArt[key].slice(prefix.length),'base64')
    assert.deepEqual(svg,readFileSync(new URL('pieces/'+key+'.svg',root)))
  }
  for(const file of ['view.js','lab.js','visuals.js']) assert.doesNotMatch(read(file),/\.\/pieces\//)
})
