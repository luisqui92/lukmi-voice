import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter,once} from 'node:events'
import {crearGrabador,comprimir} from '../src/calls/grabacion.mjs'
import {createCalls} from '../src/calls/controller.mjs'
import {queue,serve,usarGrabador} from '../src/panel/server.mjs'

const nada=()=>{},abrir=b=>{b=~b&255;const s=(((b&15)<<3)+132<<(b>>4&7))-132;return b&128?-s:s}
test('Mezcla las dos voces en su momento y comprime sin deformar',()=>{
  for(const v of [0,5,-5,1000,-1000,20000,-32768,32767])assert.ok(Math.abs(abrir(comprimir(Int16Array.of(v),1)[0])-v)<=Math.max(8,Math.abs(v)*.04),String(v))
  let t=0;const g=crearGrabador({log:nada,now:()=>t})
  assert.equal(g.empezar(),null)
  g.pedir(true);const c=g.empezar()
  c.agregar(0,new Float32Array(960).fill(.25));t=60;c.agregar(0,new Float32Array(960).fill(.25))
  t=1000;c.agregar(1,new Float32Array(960).fill(-.5));const id=c.cerrar(),a=g.leer(id)
  assert.equal(a.length,16960);assert.ok(Math.abs(abrir(a[1900])-8192)<300);assert.equal(abrir(a[5000]),0);assert.ok(Math.abs(abrir(a[16500])+16384)<600)
  g.quitar(id);assert.deepEqual(g.listas(),[]);assert.equal(c.cerrar(),null)
})
test('No se acumulan: tope de memoria, apagado y vencimiento',()=>{
  let t=0;const g=crearGrabador({log:nada,now:()=>t,tope:2000,vigencia:1000}),una=()=>{const c=g.empezar();c.agregar(0,new Float32Array(960));return c.cerrar()}
  g.pedir(true);una();const b=una(),c=una();assert.deepEqual(g.listas(),[b,c])
  g.pedir(false);assert.deepEqual(g.listas(),[]);assert.equal(g.empezar(),null)
  g.pedir(true);una();t=1001;assert.deepEqual(g.listas(),[])
})
test('Si la grabación falla, la llamada sigue igual y el resultado se anota',async()=>{
  for(const malo of [true,false]){
    const errores=[],g=crearGrabador({log:(...x)=>errores.push(x)});g.pedir(true)
    let fin,t=0;const enviados=[]
    const v={coordinator:{setExternalAudioMode(){},feedLiveAudio:(id,b)=>{enviados.push(b.length)}},hangup:async()=>{}}
    let msg;const c=createCalls({queue:{noAudio:nada,pause:nada},grabar:g.empezar,terminada:(...x)=>{fin=x},context:'',log:nada,acceptDelay:0,haciaGemini:()=>'',haciaWhatsApp:()=>new Float32Array(3000).fill(.1),
      ai:{live:{connect:async o=>{msg=o.callbacks.onmessage;return {sendRealtimeInput(){},close(){}}}}}})
    await c.incoming(v,'l'+malo,true,null,{tel:'70000001'})
    const pcm=new Float32Array(960).fill(.1);if(malo)Object.defineProperty(pcm,'length',{get(){if(new Error().stack.includes('grabacion.mjs'))throw Error('roto');return 960}})
    c.inbound(v,'l'+malo,pcm)
    msg({serverContent:{modelTurn:{parts:[{inlineData:{data:'AAAA'}}]},turnComplete:true}})
    await new Promise(r=>setTimeout(r,450))
    assert.ok(enviados.length>=2);assert.ok(c.busy());c.ended(v,'l'+malo)
    assert.equal(fin[0].tel,'70000001')
    if(malo){assert.equal(fin[3],null);assert.equal(errores.length,1)}else assert.deepEqual(g.listas(),[fin[3]])
  }
})
test('Panel: solo con el token se retira una grabación, y después desaparece',async t=>{
  const g=crearGrabador({log:nada});usarGrabador(g);const s=serve(0);await once(s,'listening');t.after(()=>s.close())
  const url='http://127.0.0.1:'+s.address().port,token=(await(await fetch(url)).text()).match(/const token='([a-f0-9]+)'/)[1]
  const api=(r,d,k=token)=>fetch(url+r,{method:'POST',headers:{origin:url,'x-panel':k},body:JSON.stringify(d??null)})
  await api('/grabar',true);const c=g.empezar();c.agregar(0,new Float32Array(960));const id=c.cerrar()
  assert.deepEqual((await(await api('/state')).json()).audios,[id])
  assert.equal((await api('/audio',id,'x')).status,400);assert.ok((await(await api("/audio",id)).arrayBuffer()).byteLength>=960)
  assert.deepEqual((await(await api('/audio-guardado',id)).json()).audios,[]);assert.equal((await api('/audio',id)).status,400)
})
test('El silencio del contacto conserva su duración: su voz no cae encima de la de LUKMI',()=>{
  let t=0;const g=crearGrabador({log:nada,now:()=>t});g.pedir(true);const c=g.empezar()
  // Como en las llamadas reales: LUKMI habla 6 s y el contacto manda 10 ms de silencio cada 60. Después contesta.
  for(;t<6000;t+=60){c.agregar(1,new Float32Array(960).fill(-.25));c.agregar(0,new Float32Array(160))}
  for(;t<8000;t+=60)c.agregar(0,new Float32Array(960).fill(.5))
  const a=g.leer(c.cerrar()),v=s=>abrir(a[Math.round(s*16000)])
  assert.ok(Math.abs(a.length/16000-8)<.3)
  for(const s of [1,3,5,5.7])assert.ok(Math.abs(v(s)+8192)<300,'LUKMI sola a los '+s)
  for(const s of [6.3,7,7.6])assert.ok(Math.abs(v(s)-16384)<600,'contacto solo a los '+s)
})
