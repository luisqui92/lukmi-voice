import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {momento} from '../src/queue/agenda.mjs'
import {crearArchivo} from '../src/queue/archivo.mjs'
import {crearCola} from '../src/queue/cola.mjs'
import {crearRegistro} from '../src/queue/registro.mjs'
import {crearResultados} from '../src/calls/resultado.mjs'
import {apertura,sobreContacto} from '../src/gemini/apertura.mjs'

const nada=()=>{},MIN=60000,T=Date.parse('2026-12-30T11:20:00-04:00'),tel='70000001'
function crear(resp=[],d=mkdtempSync(join(tmpdir(),'lukmi-'))){
  const reloj={t:T},registro=crearRegistro(d,nada,()=>reloj.t),pedidos=[],numeros=[];registro.ajustar({desde:'08:00',hasta:'20:00',pausa:0})
  const q=crearCola({now:()=>reloj.t}),x={d,reloj,registro,pedidos,numeros,q}
  const r=x.r=crearResultados({ai:{models:{generateContent:async p=>{pedidos.push(p);return {text:JSON.stringify(resp.shift())}}}},registro,queue:q,log:nada})
  q.usar(registro,r.sinConversacion);q.online({async call(n){numeros.push(n.slice(3));return x.call=Object.assign(new EventEmitter(),{callId:n+numeros.length,async hangup(){}})}},'59170000000')
  x.paso=()=>q.step(false,(v,id,c,item)=>{x.item=item},nada)
  x.hablar=async(item,t='llámame luego')=>r.terminada(item,[{quien:'Contacto',texto:t}],9)
  return x
}
const luego=o=>({resultado:'llamar_despues',resumen:'Pidió que lo llamen.',nota:'Está ocupado.',...o})
test('Entiende minutos y horas, y descarta lo que no es claro',()=>{
  assert.equal(momento({minutos:5,fecha:''},T),T+5*MIN)
  assert.equal(momento({minutos:0,fecha:'2026-12-30 15:00'},T),Date.parse('2026-12-30T19:00:00Z'))
  for(const x of [{},{minutos:0,fecha:''},{minutos:-5},{fecha:'2026-12-30 09:00'},{fecha:'mañana'},{fecha:'2026-13-40 10:00'},{minutos:99999999}])assert.equal(momento(x,T),null)
})
test('«Llámame en 5 minutos»: la lista ya terminó y a los 5 minutos llama sola, una vez',async()=>{
  const f=crear([luego({volver_minutos:5})])
  f.q.start({lista:[{tel,nombre:'Alejandra',negocio:'Flores'}]});await f.paso()
  f.call.emit('connected');await new Promise(r=>setImmediate(r));f.call.emit('ended');await f.hablar(f.item,'llámame en 5 minutos')
  assert.match(f.pedidos[0].contents,/terminó el miércoles 2026-12-30 11:20/);assert.equal(f.q.state().run,false)
  f.reloj.t=T+4.9*MIN;await f.paso();assert.equal(f.numeros.length,1)
  f.reloj.t=T+5*MIN;await f.paso();assert.deepEqual(f.numeros,[tel,tel]);assert.deepEqual(f.registro.citas(),[])
  assert.deepEqual([f.q.state().items.length,f.q.state().items[0].nombre],[1,'Alejandra'])
  const c=f.r.contacto(f.q.state().items[0]);assert.match(apertura(null,c),/Hola, Alejandra\. Soy la asistente virtual de LUKMI\. Me pediste que te llamara a esta hora\. ¿Tienes un momento\?/)
  assert.match(sobreContacto(c),/Ahora son las 11:25 en Bolivia[^]*de 08:00 a 20:00/)
  f.call.emit('ended');for(let i=0;i<3;i++){f.reloj.t+=10*MIN;await f.paso()}
  assert.equal(f.numeros.length,2)
})
test('Con una lista en curso pasa adelante, y con la lista en pausa espera',async()=>{
  const f=crear();f.registro.agendar({tel,hora:T+MIN})
  f.q.start(['70000002','70000003',tel]);await f.paso();f.reloj.t+=2*MIN
  f.q.pause();f.call.emit('ended');await f.paso();assert.equal(f.numeros.length,1);assert.equal(f.registro.citas().length,1)
  f.q.start(null);await f.paso();assert.deepEqual(f.numeros,['70000002',tel])
  f.call.emit('ended');await f.paso();f.call.emit('ended');await f.paso()
  assert.deepEqual(f.numeros,['70000002',tel,'70000003']);assert.equal(f.q.state().run,false)
})
test('Respeta horario, desconexión y «No llamar», y se cancela',async()=>{
  const f=crear();f.registro.agendar({tel,hora:Date.parse('2026-12-30T20:30:00-04:00')})
  f.reloj.t=Date.parse('2026-12-30T21:00:00-04:00');await f.paso();assert.equal(f.numeros.length,0)
  f.reloj.t=Date.parse('2026-12-31T08:00:00-04:00');await f.paso();assert.equal(f.numeros.length,1);f.call.emit('ended')
  f.registro.agendar({tel,hora:f.reloj.t});f.registro.bloquear(tel);await f.paso();await f.paso();assert.equal(f.numeros.length,1);assert.equal(f.registro.citas().length,0)
  f.registro.bloquear(tel,true);f.registro.agendar({tel,hora:f.reloj.t});f.registro.quitarCita(tel,'base');await f.paso();assert.equal(f.numeros.length,1)
  f.registro.agendar({tel,hora:f.reloj.t-25*60*MIN});await f.paso();assert.equal(f.numeros.length,1)
})
test('Solo agenda si lo pidió, una por contacto, y sobrevive a un reinicio',async()=>{
  const f=crear([luego({volver_minutos:0,volver_fecha:''}),{...luego({volver_minutos:5}),resultado:'no_interesado'},luego({volver_minutos:5}),luego({volver_fecha:'2026-12-30 15:00'})])
  await f.hablar({tel});await f.hablar({tel});assert.equal(f.registro.citas().length,0)
  await f.hablar({tel});await f.hablar({tel});assert.deepEqual(f.registro.citas().map(c=>c.hora),[Date.parse('2026-12-30T15:00:00-04:00')])
  assert.equal(crearRegistro(f.d,nada).citas().length,1)
  const a=crearArchivo(join(f.d,'l.json'),nada);a.guardar([{tel,status:'Pendiente',cita:true}]);assert.equal(a.leer()[0].cita,true)
})
test('Con la agenda dañada no llama ni la pisa, y el resto sigue',async()=>{
  const d=mkdtempSync(join(tmpdir(),'lukmi-'));writeFileSync(join(d,'agenda.json'),'{')
  const f=crear([luego({volver_minutos:5})],d);await f.hablar({tel});f.reloj.t+=9*MIN;await f.paso()
  assert.equal(f.numeros.length,0);assert.equal(f.registro.historial()[0].resultado,'Llamar después');assert.equal(readFileSync(join(d,'agenda.json'),'utf8'),'{')
})
test('Una lista llena de 50 no crece ni pierde pendientes',async()=>{
  const f=crear(),n=Array.from({length:50},(_,i)=>String(71000000+i));f.q.start(n)
  f.registro.agendar({tel,hora:T});await f.paso();assert.equal(f.registro.citas().length,1)
  f.call.emit('ended');await f.paso();const i=f.q.state().items
  assert.equal(f.numeros[1],tel);assert.equal(i.length,50);assert.equal(i.filter(x=>x.status==='Pendiente').length,49)
})
