import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spectatorFragment} from '../dist/spectator-link.js'

test('La entrada manual acepta únicamente enlaces de espectador de esta academia',()=>{
  const origin='https://academy.example',token='a'.repeat(48)
  assert.equal(spectatorFragment(origin+'/spectator#'+token,origin),'#'+token)
  assert.equal(spectatorFragment(origin+'/spectator.html#'+token,origin),'#'+token)
  assert.equal(spectatorFragment(token,origin),'#'+token)
  for(const value of ['https://other.example/spectator#'+token,origin+'/?x=1#'+token,
    origin+'/spectator?secret=1#'+token,'javascript:alert(1)',origin+'/spectator#bad']) {
    assert.equal(spectatorFragment(value,origin),null)
  }
})
