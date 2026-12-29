import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {once} from 'node:events'
import {createCalls} from '../src/calls/controller.mjs'
import {crearCola} from '../src/queue/cola.mjs'

function fixture(t) {
  let time = 1000
  let callbacks, call
  const manager = new EventEmitter()
  const inputs = [], blocks = [], events = new EventEmitter()
  const queue = crearCola()
  const v = {
    coordinator: {manager, setExternalAudioMode(){}, feedLiveAudio(id, b){blocks.push(b)}},
    async call(id){return call = Object.assign(new EventEmitter(), {callId:id})},
    hangup(){call.emit('ended')},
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
  return {v,calls,inputs,blocks,manager,queue,events,
    advance(ms){time+=ms},
    reply(){callbacks.onmessage({serverContent:{turnComplete:true,
      modelTurn:{parts:[{inlineData:{data:'AQI='}}]}}})},
    async dial(){
      queue.start(['70000001','70000002'])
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
test('Sin audio espera 15 segundos tras enviar el saludo y pausa la lista',async t=>{
  const f=fixture(t)
  await f.dial()
  f.advance(16000)
  f.reply()
  await new Promise(r=>setTimeout(r,240))
  assert.equal(f.blocks.length,1)
  f.advance(14999)
  await new Promise(r=>setTimeout(r,120))
  assert.ok(f.calls.busy())
  f.advance(1)
  await new Promise(r=>setTimeout(r,120))
  assert.equal(f.calls.busy(),false)
  assert.equal(f.queue.state().run,false)
  assert.deepEqual(f.queue.state().items.map(i=>i.status),['Sin audio','Pendiente'])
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
