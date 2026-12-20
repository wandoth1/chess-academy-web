import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createServer} from 'node:net'
import {fileURLToPath} from 'node:url'

// Use a port allocated by the OS, never one of the developer's previews.
async function unusedPort() {
  const reservation=createServer()
  reservation.listen(0,'127.0.0.1')
  await once(reservation,'listening')
  const {port}=reservation.address()
  await new Promise(resolve=>reservation.close(resolve))
  return port
}

for(const name of ['preview.mjs','test-offline-browser.mjs']) {
  test(name+' termina al recibir stop con la tubería del programa que lo lanzó aún abierta',async()=>{
    const port=await unusedPort()
    const script=fileURLToPath(new URL('../'+name,import.meta.url))
    const child=spawn(process.execPath,[script,String(port)],{windowsHide:true,stdio:'pipe'})
    let timer,stderr=''
    child.stderr.setEncoding('utf8').on('data',data=>{stderr+=data})
    const closed=once(child,'close')
    const timeout=new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Error(name+' no terminó con stop. '+stderr)),7000)
    })
    try {
      const [ready]=await Promise.race([once(child.stdout,'data'),timeout,closed])
      assert.ok(String(ready).includes('127.0.0.1:'+port+'/'),stderr)
      // The command can be split across writes. In neither case should the
      // child need EOF or termination from its parent to exit successfully.
      if(name==='preview.mjs') child.stdin.write('stop')
      else {
        child.stdin.write('st')
        await new Promise(resolve=>setTimeout(resolve,30))
        child.stdin.write('op\r\n')
      }
      assert.deepEqual(await Promise.race([closed,timeout]),[0,null],stderr)
    } finally {
      clearTimeout(timer)
      child.stdin.end()
    }
  })
}
