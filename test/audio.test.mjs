import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {once} from 'node:events'
import {createCalls} from '../src/calls/controller.mjs'
import {crearCola} from '../src/queue/cola.mjs'

function fixture(t) {
  let time = 1000
  let callbacks, call, dials = 0, hangups = 0
  const manager = new EventEmitter()
  const inputs = [], blocks = [], events = new EventEmitter()
  const queue = crearCola({now:()=>time})
  const v = {
    coordinator: {manager, setExternalAudioMode(){}, feedLiveAudio(id, b){blocks.push(b)}},
    async call(id){dials++;return call = Object.assign(new EventEmitter(), {callId:id+'-'+dials})},
    hangup(){hangups++;call.emit('ended')},
    acceptCall(){}
  }
  const ai = {live:{async connect(opts){
    callbacks = opts.callbacks
    return {sendRealtimeInput(i){inputs.push(i);events.emit('sent')},close(){}}
  }}}
  const calls = createCalls({ai,queue,context:'',log(){},acceptDelay:0,now:()=>time,
    haciaGemini:()=> 'AQI=',haciaWhatsApp:()=> new Float32Array(960)})
  queue.online(v,'59170000000')
  t.after(()=>{call?.emit('ended');calls.ended(v,'in')})
  return {dials:()=>dials,hangups:()=>hangups,v,calls,inputs,blocks,manager,queue,events,
    advance(ms){time+=ms},
    reply(){callbacks.onmessage({serverContent:{turnComplete:true,
      modelTurn:{parts:[{inlineData:{data:'AQI='}}]}}})},
    parte(){callbacks.onmessage({serverContent:{modelTurn:{parts:[{inlineData:{data:'AQI='}}]}}})},
    async dial(){
      queue.start(['70000001','70000002'])
      return this.next()
    },
    async next(){
      await calls.step()
      const ready=once(events,'sent',{signal:AbortSignal.timeout(2000)})
      call.emit('connected')
      await ready
      return call
    }}
}
for(const source of ['global','directa','motor']){
  test('Entrada '+source+' sin duplicados y con limpieza',async t=>{
    const f=fixture(t),call=await f.dial()
    f.reply()
    f.advance(12000) // el saludo ya pasó
    const pcm=new Float32Array(960).fill(0.5)
    f.manager.emit('call_inbound_audio',{callId:'otra'},pcm)
    assert.equal(f.inputs.length,1)
    const sources={
      global:()=>f.calls.inbound(f.v,call.callId,pcm),
      directa:()=>call.emit('inbound_audio',pcm),
      motor:()=>f.manager.emit('call_inbound_audio',call,pcm)
    }
    sources[source]()
    assert.ok(f.inputs[1]?.audio)
    for(const [name,emit] of Object.entries(sources))if(name!==source)emit()
    assert.equal(f.inputs.length,2)
    call.emit('ended')
    assert.equal(f.manager.listenerCount('call_inbound_audio'),0)
    assert.equal(call.listenerCount('inbound_audio'),0)
    assert.equal(f.calls.busy(),false)
  })
}
const espera=ms=>new Promise(r=>setTimeout(r,ms))
const estados=f=>f.queue.state().items.map(i=>i.status)
test('Sin audio a los 8 segundos corta, reintenta una vez y después pausa',async t=>{
  const f=fixture(t)
  await f.dial()
  f.reply()
  f.advance(7999)
  await espera(150)
  assert.ok(f.calls.busy())
  assert.equal(f.blocks.length,0)
  f.advance(1)
  await espera(150)
  assert.equal(f.calls.busy(),false)
  assert.equal(f.hangups(),1)
  assert.equal(f.queue.state().run,true)
  assert.deepEqual(estados(f),['Pendiente','Pendiente'])
  f.advance(4000)
  await f.calls.step()
  assert.equal(f.dials(),1)
  f.advance(1000)
  const call=await f.next()
  assert.match(call.callId,/^59170000001-2$/)
  assert.equal(f.dials(),2)
  f.advance(8000)
  await espera(150)
  assert.equal(f.queue.state().run,false)
  assert.deepEqual(estados(f),['Sin audio','Pendiente'])
  f.advance(10000)
  await f.calls.step()
  assert.equal(f.dials(),2)
})
test('Si el reintento tiene audio, saluda y la lista sigue',async t=>{
  const f=fixture(t)
  await f.dial()
  f.advance(8000)
  await espera(150)
  f.advance(5000)
  const call=await f.next()
  f.calls.inbound(f.v,call.callId,new Float32Array(960))
  f.reply()
  f.advance(8000)
  await espera(150)
  assert.ok(f.calls.busy())
  assert.equal(f.blocks.length,1)
  call.emit('ended')
  assert.equal(f.queue.state().run,true)
  assert.deepEqual(estados(f),['Finalizada','Pendiente'])
})
test('Si el contacto cuelga sin audio no se lo vuelve a llamar',async t=>{
  const f=fixture(t),call=await f.dial()
  f.advance(6000)
  call.emit('ended')
  assert.equal(f.queue.state().run,false)
  assert.deepEqual(estados(f),['Sin audio','Pendiente'])
})
test('Un «hola, buenos días» no corta el saludo: LUKMI lo termina y recién ahí escucha',async t=>{
  const f=fixture(t),call=await f.dial()
  const hola=()=>f.calls.inbound(f.v,call.callId,new Float32Array(960).fill(0.5))
  hola()
  assert.equal(f.inputs.length,1)
  // El saludo son 10 bloques. El contacto habla mientras suena.
  for(let i=0;i<9;i++)f.parte()
  f.reply()
  f.advance(300)
  while(f.blocks.length<5){hola();f.advance(60);await espera(20)}
  assert.equal(f.inputs.length,1)
  while(f.blocks.length<10){f.advance(60);await espera(20)}
  // Lo último que dijo no se pierde, lo del comienzo del saludo sí.
  f.advance(2000);hola()
  assert.equal(f.inputs.filter(i=>i.audio).length,1)
  hola();assert.equal(f.inputs.filter(i=>i.audio).length,2)
})
test('Lo que el contacto dice al final del saludo sí se escucha',async t=>{
  const f=fixture(t),call=await f.dial()
  const si=()=>f.calls.inbound(f.v,call.callId,new Float32Array(960).fill(0.5))
  si();f.reply();f.advance(300);si();si()
  assert.equal(f.inputs.length,1)
  while(f.blocks.length<1){f.advance(60);await espera(20)}
  si();assert.equal(f.inputs.filter(i=>i.audio).length,3)
})
test('Si el saludo queda trabado, LUKMI vuelve a escuchar igual',async t=>{
  const f=fixture(t),call=await f.dial()
  const di=()=>f.calls.inbound(f.v,call.callId,new Float32Array(960))
  di();f.parte();while(f.blocks.length<1){f.advance(60);await espera(20)}
  di();f.advance(800);di()
  assert.ok(f.inputs.some(i=>i.audio))
})
test('Si el saludo no llega en 3 segundos, vuelve a escuchar',async t=>{
  const f=fixture(t),call=await f.dial()
  f.advance(3000)
  f.calls.inbound(f.v,call.callId,new Float32Array(960).fill(0.5))
  assert.ok(f.inputs[1]?.audio)
})
test('Si dejan de llegar paquetes cuelga y la lista sigue',async t=>{
  const f=fixture(t),call=await f.dial()
  f.calls.inbound(f.v,call.callId,new Float32Array(960))
  f.advance(9900)
  await espera(150)
  assert.ok(f.calls.busy())
  f.calls.inbound(f.v,call.callId,new Float32Array(960))
  f.advance(9900)
  await espera(150)
  assert.ok(f.calls.busy())
  f.advance(100)
  await espera(150)
  assert.equal(f.calls.busy(),false)
  assert.equal(f.hangups(),1)
  assert.equal(f.queue.state().run,true)
  assert.deepEqual(estados(f),['Finalizada','Pendiente'])
})
test('Una llamada entrante bloquea la cola hasta el cierre',async t=>{
  const f=fixture(t)
  await f.calls.incoming(f.v,'in')
  assert.ok(f.inputs[0].text.includes('Cómo estás'))
  f.queue.start(['70000001'])
  await f.calls.step()
  assert.equal(f.queue.state().items[0].status,'Pendiente')
  f.calls.ended(f.v,'in')
  assert.equal(f.calls.busy(),false)
})
