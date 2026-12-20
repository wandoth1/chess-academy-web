import {tr} from './language.js'
import {createBoard,boardView} from './game.js'

// A small, non-playing board. Never borrow the main canvas or its settings.
export function preview(root) {
  let scene,closed=false
  root.innerHTML='<div class="tour-preview"><button type="button" class="secondary">'+
    tr('Probar el 3D','Try 3D')+'</button><small>'+
    tr('Vista opcional con WebGL 2. Puedes seguir en 2D.','Optional WebGL 2 preview. You can stay in 2D.')+'</small></div>'
  const box=root.firstElementChild
  function fail() {
    if(closed) return
    scene?.dispose()
    scene=null
    box.innerHTML='<p tabindex="-1" role="status">'+tr('La vista 3D no está disponible. Puedes seguir en 2D.',
      'The 3D preview is unavailable. You can continue in 2D.')+'</p>'
    box.firstElementChild.focus()
  }
  box.querySelector('button').onclick=async()=>{
    box.innerHTML='<p role="status">'+tr('Preparando el tablero…','Preparing the board…')+'</p>'
    try {
      // camera.js also imports Three.js. Keep both behind the same opt-in.
      const [{createScene},{playMinimum}]=await Promise.all([import('./board3d.js'),import('./camera.js')])
      if(closed || !root.isConnected) return
      box.innerHTML='<canvas role="img" aria-label="'+tr('Tablero 3D de nogal','3D walnut board')+'"></canvas>'+
        '<small>'+tr('Nogal · Arrastra para girar','Walnut · Drag to rotate')+'</small>'+
        '<div><input type="range" min="'+playMinimum+'" max="78" aria-label="'+tr('Inclinación','Tilt')+'">'+
        '<button type="button" class="tour-quiet">'+tr('Restablecer','Reset')+'</button></div>'
      const canvas=box.querySelector('canvas'),tilt=box.querySelector('input'),reset=box.querySelector('button')
      scene=createScene({canvas,pick:()=>{},failure:fail,tilt,reset,preview:true})
      scene.update(boardView(createBoard(),true),true,{finish:'walnut',quality:'low'})
      tilt.focus({preventScroll:true})
      box.scrollIntoView({block:'nearest',behavior:'instant'})
    } catch {fail()}
  }
  return ()=>{closed=true;scene?.dispose()}
}
