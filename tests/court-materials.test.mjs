import assert from 'node:assert/strict'
import {test} from 'node:test'
import {courtMaterials} from '../dist/immersive/court-materials.js'

test('Court textures reuse only CPU pixels, with five independent GPU maps per scene',()=>{
  const scene={environment:{},environmentIntensity:1}
  const first=new Map(),storage=new Set()
  for(const low of [true,false,true,false]) {
    const assets=[]
    const finish=courtMaterials(scene,low,asset=>{assets.push(asset);return asset})
    const maps=assets.filter(asset=>asset.isTexture)
    assert.equal(maps.length,5)
    assert.equal(finish.white.map,finish.light.map)
    assert.equal(finish.dark.map,finish.black.map)
    assert.equal(finish.gold.map,finish.bronze.map)
    assert.equal(finish.white.map.image.width,low?256:512)
    let disposed=0
    for(const [i,map] of maps.entries()) {
      const pixels=map.image.data.buffer
      storage.add(pixels)
      const earlier=first.get(low)?.[i]
      if(earlier) {
        assert.notEqual(map,earlier)
        assert.equal(pixels,earlier.image.data.buffer)
      }
      map.addEventListener('dispose',()=>disposed++)
    }
    if(!first.has(low))first.set(low,maps)
    finish.reset()
    assets.forEach(asset=>asset.dispose())
    assert.equal(disposed,5)
  }
  // Two reusable shadows plus three mineral maps at each resolution.
  assert.equal(storage.size,8)
  assert.ok([...storage].reduce((bytes,data)=>bytes+data.byteLength,0)<=4.1*1024**2)
})
