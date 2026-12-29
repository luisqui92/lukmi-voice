import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {mkdtempSync,readFileSync,statSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {crearCola} from '../src/queue/cola.mjs'
import {crearArchivo} from '../src/queue/archivo.mjs'
import {createCalls} from '../src/calls/controller.mjs'

const nada=()=>{}
const ruta=()=>join(mkdtempSync(join(tmpdir(),'lukmi-')),'sub','lista.json')
function linea(){
  const l={numeros:[]}
  l.v={async call(n){l.numeros.push(n);return l.call=Object.assign(new EventEmitter(),{callId:n,async hangup(){}})}}
  return l
}
test('Tras reiniciar, la lista sigue en pausa y no repite la llamada cortada',async()=>{
  const f=ruta(),a=linea(),b=linea(),q=crearCola()
  q.persistir(crearArchivo(f,nada));q.online(a.v,'59170000000')
  q.start(['70000001','70000002','70000003'])
  await q.step(false,nada,nada);a.call.emit('connected');a.call.emit('ended')
  await q.step(false,nada,nada)
  assert.equal(JSON.parse(readFileSync(f))[1].status,'Marcando')
  assert.equal(statSync(f).mode&0o777,0o600)
  const r=crearCola();r.persistir(crearArchivo(f,nada));r.online(b.v,'59170000000')
  assert.deepEqual(r.state().items.map(i=>i.status),['Finalizada','Revisar','Pendiente'])
  assert.equal(r.state().run,false)
  await r.step(false,nada,nada);assert.equal(b.numeros.length,0)
  r.start(null);await r.step(false,nada,nada)
  assert.deepEqual(b.numeros,['59170000003'])
})
test('Un archivo dañado no impide arrancar',()=>{
  const f=join(mkdtempSync(join(tmpdir(),'lukmi-')),'l.json'),q=crearCola()
  for(const t of ['{','{}','[{"tel":"1"}]','[null]']){
    writeFileSync(f,t);q.persistir(crearArchivo(f,nada));assert.deepEqual(q.state().items,[])
  }
})
test('Una desconexión breve no detiene la lista, y se puede pausar mientras tanto',async()=>{
  const a=linea(),b=linea(),q=crearCola()
  q.online(a.v,'59170000000');q.start(['70000001','70000002'])
  q.offline(a.v);await q.step(false,nada,nada);assert.equal(a.numeros.length,0)
  q.online(b.v,'59170000000');await q.step(false,nada,nada);assert.equal(b.numeros.length,1)
  b.call.emit('connected');b.call.emit('ended')
  q.offline(b.v);q.pause();q.online(a.v,'59170000000');await q.step(false,nada,nada)
  assert.equal(a.numeros.length,0)
})
test('Al apagar se cuelga la llamada en curso',async()=>{
  const cortadas=[],v={coordinator:{setExternalAudioMode(){}},hangup:async id=>cortadas.push(id)}
  const c=createCalls({queue:crearCola(),ai:{live:{connect:()=>new Promise(nada)}},context:'',log(){},acceptDelay:0})
  assert.equal(c.cerrar(),false)
  c.incoming(v,'x',true);await new Promise(r=>setTimeout(r,20))
  assert.equal(c.cerrar(),true);await new Promise(r=>setImmediate(r))
  assert.deepEqual(cortadas,['x'])
})
