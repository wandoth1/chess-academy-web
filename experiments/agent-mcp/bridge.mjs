// What an MCP client starts: it only joins its stdio to one seat's local pipe.
// It holds no credential and chooses nothing.
import {connect} from 'node:net'

const socket=connect(process.argv[2]??'')
socket.on('connect',()=>{
  process.stdin.pipe(socket)
  socket.pipe(process.stdout)
})
socket.on('error',()=>{
  process.stderr.write('This seat is not available.\n')
  process.exitCode=1
})
socket.on('close',()=>process.stdin.destroy())
process.stdout.on('error',()=>socket.destroy())
