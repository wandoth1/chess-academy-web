import assert from 'node:assert/strict'

// Each test file has its own process. Check the same board positions and
// explanations after the English locale has been selected at module startup.
globalThis.location=new URL('https://academy.example/?lang=en')
const {language}=await import('../dist/language.js')
assert.equal(language,'en')
await import('./tour-chess.test.mjs')
