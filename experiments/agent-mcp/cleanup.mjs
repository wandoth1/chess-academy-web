// Every cleaning step runs even if an earlier one fails or hangs. Returns the
// names of those that did not finish; the error text is never kept.
export async function cleanAll(steps,limit=15000) {
  const failed=[]
  for(const [name,step] of steps) {
    let timer
    try {
      await Promise.race([Promise.resolve().then(step),
        new Promise((_,reject)=>timer=setTimeout(()=>reject(Error('timeout')),limit))])
    } catch {failed.push(name)}
    clearTimeout(timer)
  }
  return failed
}

// Makes these the only handlers of the interrupt signals. Miniflare adds one of
// its own that ends the process at once, with the cleaning half done.
export function ownSignals(handler,target=process) {
  const names=['SIGINT','SIGTERM','SIGHUP','SIGBREAK']
  for(const name of names) target.removeAllListeners(name)
  for(const name of names) target.on(name,handler)
  target.on('newListener',(name,added)=>{
    if(names.includes(name) && added!==handler) process.nextTick(()=>target.removeListener(name,added))
  })
}
