// Execute our bundled Worker and its real Stockfish WASM in a Node VM.
// The only allowed fetch is served from disk. No HTTP, subprocess or DOM.
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
import {Engine} from '../dist/engine.js'

export function wasmEngine(t) {
  const requests = []
  const previous = globalThis.Worker
  globalThis.Worker = class {
    constructor(url) {
      assert.equal(url.href, new URL('../dist/vendor/stockfish.js', import.meta.url).href)
      this.context = {
        importScripts() {}, location: new URL('https://example.invalid/vendor/stockfish.js'),
        performance, TextDecoder, TextEncoder, console, WebAssembly, setTimeout, clearTimeout,
        onmessage: null, postMessage: data => queueMicrotask(() => this.onmessage?.({data})),
        fetch: async path => {
          requests.push(path)
          assert.equal(path, 'https://example.invalid/vendor/stockfish.wasm')
          const wasm = readFileSync(new URL('../dist/vendor/stockfish.wasm', import.meta.url))
          return new Response(wasm, {headers: {'Content-Type': 'application/wasm'}})
        }
      }
      this.context.self = this.context
      vm.runInNewContext(readFileSync(url, 'utf8'), this.context)
    }
    postMessage(data) { queueMicrotask(() => this.context.onmessage({data})) }
    terminate() {}
  }
  const engine = new Engine()
  t.after(() => {
    engine.dispose()
    if (previous) globalThis.Worker = previous
    else delete globalThis.Worker
  })
  return {engine, requests}
}
