import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as T from '../dist/vendor/three.module.min.js'
import {geometrySet} from '../dist/royal-set.js'

for(const quality of ['low','high']) {
  test('La brida y el ojo del caballo tocan la talla y siguen visibles en ambos perfiles · '+quality,()=>{
    const material=new T.MeshBasicMaterial({side:T.DoubleSide})
    const meshes=geometrySet('N',quality).map(g=>new T.Mesh(g,material))
    for(const side of [-1,1]) {
      const depths=(x,y)=>{
        const ray=new T.Raycaster(new T.Vector3(x,y,side),new T.Vector3(0,0,-side))
        return meshes.map(m=>ray.intersectObject(m).filter(h=>h.distance<1).map(h=>h.distance))
      }
      // The visible side of the strap must be in front of the head, and
      // the back must intersect it, including on the bridge of the nose.
      for(const [x,y] of [[-.045,.996],[-.112,.87],[-.176,.844],[-.218,.812],[-.303,.862]]) {
        const [head,strap]=depths(x,y)
        assert(strap[0]<head[0]&&strap.at(-1)>head[0],JSON.stringify({side,x,y,head,strap}))
      }
      const [head,rim,pupil]=depths(-.148,.974)
      assert(pupil[0]<rim[0]&&rim[0]<head[0])
      assert(pupil.at(-1)>rim[0]&&rim.at(-1)>head[0])
    }
    meshes.forEach(m=>m.geometry.dispose())
    material.dispose()
  })

  test('Las seis almenas tienen cresta y hombros inclinados dentro del perfil original · '+quality,()=>{
    const parts=geometrySet('R',quality)
    const tower=new T.Mesh(parts[0],new T.MeshBasicMaterial())
    const height=angle=>{
      const from=new T.Vector3(.225*Math.cos(angle),1,-.225*Math.sin(angle))
      return new T.Raycaster(from,new T.Vector3(0,-1,0)).intersectObject(tower)[0].point.y
    }
    for(let i=0;i<6;i++) {
      const angle=Math.PI*(i+.5)/3
      const top=height(angle)
      assert(top>.945&&top<=.954)
      for(const side of [-1,1]) assert(height(angle+side*.24)<top-.003)
    }
    parts.forEach(g=>g.dispose())
    tower.material.dispose()
  })
}
