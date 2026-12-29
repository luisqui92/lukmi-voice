import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {crearColgado,crearRastro,startWhatsApp} from '../src/whatsapp/client.mjs'
import {createCalls} from '../src/calls/controller.mjs'
import {crearCola} from '../src/queue/cola.mjs'

const tick=()=>new Promise(r=>setImmediate(r))
const colgar={tag:'call',content:[{tag:'terminate'}]}
function sock(){
  const s={ok:true,enviados:[],async sendNode(n){if(!s.ok)throw Error('cerrada');s.enviados.push(n)}}
  return s
}
test('Colgar tras una caída sale por la conexión nueva, antes o después de reconectar',async()=>{
  const c=crearColgado(()=>{}),a=sock(),b=sock()
  const ca=c.envolver(a),cb=c.envolver(b)
  await ca.abrir()
  a.ok=false;ca.cerrar()
  await a.sendNode(colgar)
  assert.equal(b.enviados.length,0)
  await cb.abrir()
  assert.deepEqual(b.enviados,[colgar])
  await a.sendNode(colgar)
  assert.equal(b.enviados.length,2)
  await assert.rejects(a.sendNode({tag:'call',content:[{tag:'offer'}]}))
})
async function iniciar(atender){
  const ev=new EventEmitter(),v=new EventEmitter(),r={rechazadas:[],atendidas:[]}
  v.listen=async()=>{};v.rejectCall=async id=>{r.rechazadas.push(id)}
  startWhatsApp({
    baileys:{default:()=>({ev,async sendNode(){},user:{id:'59170000000:1@x'}}),fetchLatestBaileysVersion:async()=>({}),
      useMultiFileAuthState:async()=>({state:{creds:{me:{}}},saveCreds(){}})},
    Voip:function(){return v},queue:{online(){},offline(){}},log(){},atender,
    calls:{incoming:(_,id)=>r.atendidas.push(id),busy:()=>false,ended(){},disconnected(){}}
  })
  await tick()
  ev.emit('connection.update',{connection:'open'})
  await tick()
  v.emit('call_incoming',{callId:'x'})
  await tick()
  return r
}
test('Las entrantes se rechazan salvo que se active atender',async()=>{
  assert.deepEqual(await iniciar(),{rechazadas:['x'],atendidas:[]})
  assert.deepEqual(await iniciar(true),{rechazadas:[],atendidas:['x']})
})
test('Una desconexión sin llamada no detiene el programa',()=>{
  const calls=createCalls({queue:crearCola(),ai:{},context:{},log(){}})
  assert.doesNotThrow(()=>calls.disconnected(undefined))
})
test('Un error al marcar pausa la lista, pero permite continuarla',async()=>{
  const q=crearCola()
  let falla=true
  q.online({async call(){if(falla)throw Error();return Object.assign(new EventEmitter(),{callId:'1',async hangup(){}})}},'59170000000')
  q.start(['70000001','70000002'])
  await q.step(false,()=>{},()=>{});await tick()
  assert.deepEqual([q.state().run,q.state().locked,q.state().items[0].status],[false,false,'Revisar'])
  falla=false
  q.start()
  await q.step(false,()=>{},()=>{})
  assert.equal(q.state().items[1].status,'Marcando')
})
test('Si no se pudo colgar, la línea sigue bloqueada',async()=>{
  const q=crearCola()
  const call=Object.assign(new EventEmitter(),{callId:'1',async hangup(){throw Error()}})
  q.online({async call(){return call}},'59170000000')
  q.start(['70000001'])
  await q.step(false,()=>{},()=>{})
  call.emit('error');await tick()
  assert.equal(q.state().locked,true)
})

test('El rastro del corte muestra tipos y tiempos, nunca números',()=>{
  let t=1000;const r=crearRastro(()=>t)
  r.sale({tag:'call',attrs:{to:'59170000001@s.whatsapp.net',id:'SECRETO'},content:[{tag:'offer'}]})
  t=21000;r.datos();r.entra({tag:'ack',attrs:{class:'call',type:'offer',from:'59170000001@x',error:'500'}})
  t=31000
  assert.equal(r.texto(),'datos hace 10s, leídos hace 10s: 30s>call.offer 10s<ack.call.offer.error500')
  for(let i=0;i<50;i++)r.entra(new Uint8Array(3))
  assert.doesNotMatch(r.texto(),/7000|SECRETO/)
})
