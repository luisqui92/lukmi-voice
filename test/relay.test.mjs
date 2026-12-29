import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {modificar} from '../src/whatsapp/relay-experimental.mjs'
import {crearCola} from '../src/queue/cola.mjs'

const ruta='/voip/relay/WaManualRelay.js'
const original="this.rejectedModes.add(`${relayInfo.ip}|${conn.mode}`);\nthis.logger.info('[RELAY] allocate accepted', {})\n"
test('El relay experimental avisa del rechazo',()=>{
  assert.match(modificar(ruta,original),/this\.emit\('relay_rechazado'\)/)
})
test('El relay experimental no toca una versión distinta',()=>{
  assert.equal(modificar(ruta,'otra versión'),null)
  assert.equal(modificar(ruta,original+original),null)
})
test('Un relay de otra región usa su propio token',()=>{
  const ack='/voip/relay/relay-ack.js'
  const src="const tokenId = rcNode.attrs?.id || '0';\nconst tokenId = rcNode.attrs?.token_id || '0';\n"
  assert.match(modificar(ack,src),/token_id \|\| rcNode\.attrs\?\.xtoken_id/)
})
function fixture(alMarcar=()=>{},tels=['70000001','70000002']){
  let time=0,last,n=0,conectadas=0
  const q=crearCola({now:()=>time}),marcados=[]
  q.online({async call(tel){
    const callId='c'+ ++n
    marcados.push(tel)
    alMarcar(q,callId)
    return last=Object.assign(new EventEmitter(),{callId,async hangup(){this.emit('ended')}})
  }},'59170000000')
  q.start(tels)
  return {q,marcados,last:()=>last,conectadas:()=>conectadas,avanzar:ms=>{time+=ms},
    paso:()=>q.step(false,()=>{conectadas++},()=>{}),estados:()=>q.state().items.map(i=>i.status)}
}
const tick=()=>new Promise(r=>setImmediate(r))
test('Relay rechazado antes de atender: corta y vuelve a marcar',async()=>{
  const f=fixture()
  await f.paso()
  assert.equal(f.q.rechazada('otra'),false)
  assert.equal(f.q.rechazada('c1'),true)
  f.last().emit('connected')
  await tick()
  assert.equal(f.conectadas(),0)
  assert.deepEqual(f.estados(),['Pendiente','Pendiente'])
  await f.paso()
  assert.equal(f.marcados.length,1)
  f.avanzar(5000)
  await f.paso()
  assert.deepEqual(f.marcados,['59170000001','59170000001'])
  f.last().emit('connected')
  await tick()
  assert.equal(f.conectadas(),1)
  assert.equal(f.q.rechazada('c2'),false)
  f.last().emit('ended')
  assert.deepEqual(f.estados(),['Finalizada','Pendiente'])
  assert.equal(f.q.state().run,true)
})
test('Tras cuatro rechazos sigue con el próximo y pausa si fallan varios seguidos',async()=>{
  const f=fixture((q,id)=>q.rechazada(id),['70000001','70000002','70000003','70000004'])
  for(let i=0;i<20;i++){await f.paso();await tick();f.avanzar(5000)}
  assert.equal(f.marcados.length,12)
  assert.deepEqual(f.estados(),['Sin audio','Sin audio','Sin audio','Pendiente'])
  assert.equal(f.q.state().run,false)
  assert.equal(f.q.state().locked,false)
})
