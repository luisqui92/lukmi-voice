import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,statSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {crearCola} from '../src/queue/cola.mjs'
import {crearArchivo} from '../src/queue/archivo.mjs'
import {crearRegistro} from '../src/queue/registro.mjs'
import {crearResultados} from '../src/calls/resultado.mjs'
import {createCalls} from '../src/calls/controller.mjs'
import {BASE,instrucciones} from '../src/gemini/prompt.mjs'
import {apertura,sobreContacto} from '../src/gemini/apertura.mjs'

const nada=()=>{},dir=()=>mkdtempSync(join(tmpdir(),'lukmi-')),T=Date.parse('2026-12-29T10:00:00-04:00')
const camp={nombre:'Plan',empresa:'LUKMI',saludo:'Hola, te llamo por el plan. Esta llamada se graba. ¿Podés hablar?',info:'x',oferta:'Plan mensual a Bs 500'}
const di=(...t)=>t.map(texto=>({quien:'Contacto',texto}))
function crear(resp){
  const d=dir(),reloj={t:T},registro=crearRegistro(d,nada,()=>reloj.t),pedidos=[]
  const r=crearResultados({ai:{models:{generateContent:async p=>{pedidos.push(p);return {text:JSON.stringify(resp.shift())}}}},registro,queue:crearCola(),log:nada,espera:50})
  return {d,reloj,registro,pedidos,r}
}
test('Memoria: una nota por número y campaña, sin mezclar productos, y vence',async()=>{
  const f=crear([{resultado:'interesado',resumen:'r',nota:'Preguntó precio.\n"Llamar" de tarde.',nombre:'Carlos',negocio:'Inventado SA'},{resultado:'acepto',resumen:'r',nota:'Confirmó el plan.',nombre:'',negocio:''}])
  const a=f.registro.guardarCampana(camp),b=f.registro.guardarCampana({...camp,nombre:'Otro',oferta:''}),tel='70000001'
  await f.r.terminada({tel,campana:a},di('soy cárlos, ¿cuánto cuesta?'),30)
  assert.deepEqual(f.registro.recordar(tel,a),{nombre:'Carlos',negocio:'',nota:'Preguntó precio. Llamar de tarde.',resultado:'Interesado',dias:0})
  for(const c of [b,undefined])assert.equal(f.registro.recordar(tel,c),null)
  assert.equal(f.registro.recordar('70000002',a),null)
  assert.equal(f.registro.historial()[0].nombre,'Carlos')
  f.reloj.t+=3*864e5
  await f.r.terminada({tel,campana:a},di('sí, lo confirmo'),30)
  assert.match(f.pedidos[1].contents,/Nota anterior: Preguntó precio/);assert.equal(f.registro.historial()[0].resultado,'Aceptó, falta pago')
  const archivo=join(f.d,'memoria.json');assert.equal(statSync(archivo).mode&0o777,0o600);assert.equal(JSON.parse(readFileSync(archivo)).length,1)
  assert.equal(crearRegistro(f.d,nada,()=>f.reloj.t).recordar(tel,a).nota,'Confirmó el plan.')
  f.reloj.t+=91*864e5;assert.deepEqual(f.registro.recordar(tel,a),{nombre:'Carlos',negocio:''})
  f.registro.olvidar(tel,a);assert.equal(f.registro.recordar(tel,a),null)
})
test('Buzón no borra la memoria, y sin oferta no se puede marcar una venta',async()=>{
  const f=crear([{resultado:'interesado',nota:'Quiere el plan.'},{resultado:'buzon',nota:'grabación'},{resultado:'sin_definir',nota:'nada'},{resultado:'acepto'},{resultado:'acepto'}]),tel='70000001'
  for(let i=0;i<4;i++)await f.r.terminada({tel},di('hola'),5)
  assert.equal(f.registro.recordar(tel).nota,'Quiere el plan.');assert.equal(f.registro.historial()[0].resultado,'Sin clasificar')
  assert.doesNotMatch(f.pedidos[0].contents,/acepto|\{/);assert.ok(!f.pedidos[0].config.responseSchema.properties.resultado.enum.includes('acepto'))
})
test('Con la memoria dañada la llamada sale igual y el archivo no se pisa',async()=>{
  const d=dir();writeFileSync(join(d,'memoria.json'),'{');const registro=crearRegistro(d,nada)
  const r=crearResultados({ai:{models:{generateContent:async()=>({text:'{"resultado":"interesado","resumen":"ok"}'})}},registro,queue:crearCola(),log:nada})
  await r.terminada({tel:'70000001'},di('hola'),5)
  assert.equal(registro.historial()[0].resultado,'Interesado');assert.equal(readFileSync(join(d,'memoria.json'),'utf8'),'{')
  assert.equal(apertura(null,r.contacto({tel:'70000002'})),apertura(null,null))
})
test('Saluda por nombre y negocio, no cuenta lo hablado y conserva el aviso de grabación',async()=>{
  const con={nombre:'Carlos',negocio:'El Sol',nota:'Le pareció caro.',resultado:'Interesado',dias:3},t=apertura(camp,con)
  assert.match(t,/a Carlos por su nombre[^]*asistente virtual de LUKMI[^]*si tiene un momento[^]*hablaron hace unos días: menciónalo sin contar[^]*tal cual, aunque te alargues: «Esta llamada se graba\.»/)
  assert.doesNotMatch(t,/caro/);assert.doesNotMatch(apertura(camp,{...con,nombre:''}),/por su nombre|Carlos/)
  assert.match(apertura(camp,{nombre:'Ana'}),/a Ana por su nombre[^]*«Te llamo por el plan\./)
  assert.match(apertura(null,{nombre:'Ana'}),/«Soy la asistente virtual de LUKMI\. Te llamo por la publicidad/)
  const visto=[],c=createCalls({queue:crearCola(),campana:()=>camp,contacto:()=>con,ai:{live:{connect:async o=>{visto.push(o.config.systemInstruction);return {sendRealtimeInput:m=>m.text&&visto.push(m.text),close(){}}}}},context:'',log:nada,acceptDelay:0})
  c.incoming({coordinator:{setExternalAudioMode(){}},hangup:async()=>{}},'l',true,null,{tel:'70000001'});await new Promise(r=>setTimeout(r,20));c.cerrar()
  assert.match(visto[0],/Bs 500[^]*«Le pareció caro\.»/);assert.equal(visto[1],t)
})
test('Solo intenta cerrar con oferta cargada, y el negocio sobrevive a un reinicio',()=>{
  assert.match(instrucciones({id:'x',...camp},''),/cerrar esta venta[^]*Nunca cambies el precio/);assert.doesNotMatch(instrucciones({id:'x',...camp,oferta:''},''),/cerrar esta venta/)
  const q=crearCola();q.online({},'59170000000');q.start({lista:[{tel:'70000001',nombre:'Ana',negocio:' El Sol '}]})
  const f=crearArchivo(join(dir(),'l.json'),nada);f.guardar(q.state().items);assert.equal(f.leer()[0].negocio,'El Sol')
})
test('LUKMI no recibe instrucciones en argentino, y corrige el saludo viejo guardado',()=>{
  const con={nombre:'Ana',negocio:'Sur',nota:'x',resultado:'Interesado',dias:1},c={...camp,id:'x',saludo:'Hola.',objeciones:'x'}
  const todo=[instrucciones(null,''),instrucciones(c,''),sobreContacto(con),sobreContacto({}),apertura(null,null),apertura(c,con),apertura(c,{nombre:'Ana'})].join(' ')
  assert.doesNotMatch(todo,/(?<!\p{L})(vos|sos|acá|usá|decí|decil[oe]|hacé|tenés|podés|sabés|llamás|despedite|esperá|respondé|preguntá|contá|seguí|retomá|volvé|repetí|cerrá|usala|creele)(?!\p{L})/iu)
  assert.match(todo,/Gracias por tu tiempo\. ¡Hasta luego!/)
  const d=dir();writeFileSync(join(d,'campanas.json'),JSON.stringify([{...BASE,saludo:BASE.saludo.replace('Tienes','Tenés')}]))
  assert.equal(crearRegistro(d,nada).campana().saludo,BASE.saludo)
})
test('La voz se elige en Ajustes, y si Gemini la rechaza vuelve a la de siempre',async()=>{
  const d=dir();writeFileSync(join(d,'ajustes.json'),'{"desde":"08:00","hasta":"20:00","pausa":5}')
  const r=crearRegistro(d,nada);assert.equal(r.ajustes().voz,'Aoede')
  assert.throws(()=>r.ajustar({desde:'08:00',hasta:'20:00',pausa:5,voz:'X'}));r.ajustar({desde:'08:00',hasta:'20:00',pausa:5,voz:'Sulafat'})
  assert.equal(crearRegistro(d,nada).ajustes().voz,'Sulafat')
  const voces=[],textos=[],c=createCalls({queue:crearCola(),voz:()=>r.ajustes().voz,ai:{live:{connect:async o=>{voces.push(o.config.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName);if(voces.length===1)throw Error('voz');return {sendRealtimeInput:m=>m.text&&textos.push(m.text),close(){}}}}},context:'',log:nada,acceptDelay:0})
  c.incoming({coordinator:{setExternalAudioMode(){}},hangup:async()=>{}},'l',true,null,{tel:'70000001'});await new Promise(x=>setTimeout(x,700));c.cerrar()
  assert.deepEqual(voces,['Sulafat','Aoede']);assert.match(textos[0],/Acaban de atender tu llamada/)
})
test('Un «hola» en medio de una frase no la hace saltar a otro tema, con oferta o sin ella',()=>{
  for(const c of [null,{id:'x',empresa:'E',saludo:'Hola',oferta:'Pantalla a 100 Bs'}])assert.match(instrucciones(c,''),/«hola»[^.]*retómala[^]*sigue con el motivo[^]*No inventes precios[^]*inteligencia artificial[^]*hablar con una persona/)
})
