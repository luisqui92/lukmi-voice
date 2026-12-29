import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {mkdtempSync,readFileSync,statSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {crearCola} from '../src/queue/cola.mjs'
import {crearArchivo} from '../src/queue/archivo.mjs'
import {crearRegistro} from '../src/queue/registro.mjs'
import {crearResultados} from '../src/calls/resultado.mjs'
import {createCalls} from '../src/calls/controller.mjs'

const nada=()=>{},dir=()=>mkdtempSync(join(tmpdir(),'lukmi-'))
const a=h=>()=>Date.parse('2026-12-29T'+h+':00-04:00')
const hablar=(...t)=>t.map((texto,i)=>({quien:i%2?'LUKMI':'Contacto',texto}))
function crear(responder,d=dir()){
  const registro=crearRegistro(d,nada,a('10:00')),pedidos=[]
  const ai={models:{async generateContent(p){pedidos.push(p);return {text:await responder(p)}}}}
  return {d,registro,pedidos,r:crearResultados({ai,registro,queue:crearCola(),log(){},espera:50})}
}
test('Clasifica, guarda el resumen y no guarda el diálogo',async()=>{
  const f=crear(()=>'{"resultado":"interesado","resumen":"Pidió precios."}'),item={tel:'70000001'}
  await f.r.terminada(item,hablar('quiero saber precios SECRETO'),40)
  assert.deepEqual([item.resultado,item.resumen,item.segundos],['Interesado','Pidió precios.',40])
  const h=f.registro.historial();assert.equal(h.length,1);assert.equal(h[0].resultado,'Interesado')
  const archivo=join(f.d,'historial.jsonl')
  assert.equal(statSync(archivo).mode&0o777,0o600);assert.doesNotMatch(readFileSync(archivo,'utf8'),/SECRETO/)
  assert.match(f.pedidos[0].contents,/SECRETO/);assert.equal(f.registro.bloqueado('70000001'),false)
})
test('Quien pide no ser llamado queda bloqueado, también si Gemini falla o se cuelga',async()=>{
  const uno=crear(()=>'{"resultado":"no_llamar","resumen":"x"}');await uno.r.terminada({tel:'70000001'},hablar('hola'),9)
  assert.equal(crearRegistro(uno.d,nada).bloqueado('70000001'),true)
  for(const falla of [()=>{throw Error()},()=>new Promise(nada),()=>'{"resultado":"toString"}']){
    const f=crear(falla)
    await f.r.terminada({tel:'70000001'},hablar('Por favor no me vuelvan a llamar'),9)
    await f.r.terminada({tel:'70000002'},hablar('no me llames ahora, llamame mañana'),9)
    assert.deepEqual(f.registro.bloqueados(),['70000001'])
    assert.equal(f.registro.historial()[0].resultado,'Sin clasificar')
  }
})
test('No marca bloqueados ni fuera de horario, y respeta la pausa',async()=>{
  let hora='07:59',t=0
  const registro=crearRegistro(dir(),nada,()=>a(hora)()),numeros=[],perdidas=[];let call
  registro.bloquear('70000001');registro.ajustar({desde:'08:00',hasta:'20:00',pausa:30})
  const q=crearCola({now:()=>t});q.usar(registro,(i,s)=>perdidas.push([i.tel,s]))
  q.online({async call(n){numeros.push(n);return call=Object.assign(new EventEmitter(),{callId:n,async hangup(){}})}},'59170000000')
  const paso=()=>q.step(false,nada,nada)
  q.start(['70000001','70000002','70000003'])
  await paso();assert.equal(q.state().items[0].status,'Pendiente');assert.equal(q.state().fuera,true)
  hora='08:00';await paso();assert.equal(q.state().items[0].status,'No llamar');assert.equal(numeros.length,0)
  await paso();call.emit('ended');assert.deepEqual(perdidas,[['70000002','No atendió']])
  t=29000;await paso();assert.equal(numeros.length,1)
  t=30000;hora='20:00';await paso();assert.equal(numeros.length,1)
  hora='19:59';await paso();assert.deepEqual(numeros,['59170000002','59170000003'])
})
test('Si la lista de no llamar está dañada no se llama a nadie, y se rechazan ajustes inválidos',()=>{
  const d=dir();writeFileSync(join(d,'no-llamar.json'),'{')
  const r=crearRegistro(d,nada),q=crearCola();q.usar(r);q.online({},'59170000000')
  assert.throws(()=>q.start(['70000001']),/no llamar/);assert.throws(()=>r.bloquear('70000001'))
  assert.equal(readFileSync(join(d,'no-llamar.json'),'utf8'),'{')
  for(const x of [null,{desde:'20:00',hasta:'08:00',pausa:1},{desde:'08:00',hasta:'25:00',pausa:1},{desde:'08:00',hasta:'20:00',pausa:-1}])assert.throws(()=>r.ajustar(x))
})
test('La transcripción de la llamada llega al resultado y sobrevive a un reinicio',async()=>{
  let cb,config,fin;const d=dir(),q=crearCola(),v={coordinator:{setExternalAudioMode(){}},hangup:async()=>{}}
  const c=createCalls({queue:q,ai:{live:{connect:async o=>{cb=o.callbacks;config=o.config;return {sendRealtimeInput(){},close(){}}}}},context:'',log(){},acceptDelay:0,haciaWhatsApp:x=>x,terminada:(...x)=>{fin=x}})
  const item={tel:'70000001'};c.incoming(v,'x',true,null,item);await new Promise(r=>setTimeout(r,20))
  assert.deepEqual(config.inputAudioTranscription,{})
  for(const s of [{outputTranscription:{text:'Hola'}},{inputTranscription:{text:'no me '}},{inputTranscription:{text:'interesa'}}])cb.onmessage({serverContent:s})
  c.cerrar()
  assert.equal(fin[0],item);assert.deepEqual(fin[1],[{quien:'LUKMI',texto:'Hola'},{quien:'Contacto',texto:'no me interesa'}])
  const f=crearArchivo(join(d,'l.json'),nada);f.guardar([{tel:'70000001',status:'Finalizada',resultado:'Interesado',resumen:'ok',segundos:5}])
  assert.equal(f.leer()[0].resultado,'Interesado')
})

test('Suena 55 segundos y anota si cortó LUKMI o terminó antes',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date']})
  const q=crearCola(),notas=[];let call
  q.usar(crearRegistro(dir(),nada,a('10:00')),nada,(...x)=>notas.push(x.join(' ').trim()))
  q.online({async call(n,...resto){assert.equal(resto.length,0);return call=Object.assign(new EventEmitter(),{callId:n,async hangup(){call.emit('ended')}})}},'59170000000')
  q.start(['70000001','70000002'])
  await q.step(false,nada,nada);t.mock.timers.tick(54000);assert.equal(notas.length,0)
  t.mock.timers.tick(1000);await new Promise(r=>setImmediate(r))
  t.mock.timers.tick(20000);await q.step(false,nada,nada);t.mock.timers.tick(9000);call.emit('ended')
  assert.deepEqual(notas,['MARCADA No atendió tras 55 s cortó LUKMI','MARCADA No atendió tras 9 s'])
  assert.deepEqual(q.state().items.map(i=>i.status),['No atendió','No atendió'])
})

test('Si la librería rechaza la llamada, el motivo queda anotado sin el número',async()=>{
  const q=crearCola(),notas=[];q.usar(crearRegistro(dir(),nada,a('10:00')),nada,(...x)=>notas.push(x.join(' ')))
  q.online({async call(){throw Error('falla con 59170000001')}},'59170000000')
  q.start(['70000001']);await q.step(false,nada,nada)
  assert.equal(notas[0],'ERROR llamada falla con #');assert.equal(q.state().items[0].status,'Revisar')
})
