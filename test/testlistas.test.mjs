import test from 'node:test'
import assert from 'node:assert/strict'
import {once,EventEmitter} from 'node:events'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {queue as q,serve,usarRegistro} from '../src/panel/server.mjs'
import {crearRegistro} from '../src/queue/registro.mjs'
import {createCalls} from '../src/calls/controller.mjs'
import {BASE,instrucciones} from '../src/gemini/prompt.mjs'

const nada=()=>{},dir=mkdtempSync(join(tmpdir(),'lukmi-')),a10=()=>Date.parse('2026-12-29T10:00:00-04:00')
const registro=crearRegistro(dir,nada,a10);registro.ajustar({desde:'08:00',hasta:'20:00',pausa:0})
usarRegistro(registro);q.usar(registro)
const otra={nombre:'Clínica',empresa:'Dental Sur',saludo:'Hola,\n soy de Dental Sur. ¿Podés hablar?',objetivo:'Ofrecer control gratis',info:'Atiende de 9 a 18.'}

test('Panel: campañas, nombres y listas por la API',async t=>{
  const server=serve(0);await once(server,'listening');t.after(()=>server.close())
  const url='http://127.0.0.1:'+server.address().port,pagina=await(await fetch(url)).text(),token=pagina.match(/const token='([a-f0-9]+)'/)[1]
  assert.doesNotThrow(()=>new Function(pagina.split('<script>')[1].split('</scr'+'ipt>')[0]))
  const api=async(r,d)=>{const x=await fetch(url+r,{method:'POST',headers:{origin:url,'x-panel':token},body:JSON.stringify(d??null)});return [x.status,await x.text()]}
  const llamadas=[];let ultima
  q.online({async call(n){llamadas.push(n);return ultima=Object.assign(new EventEmitter(),{callId:n,async hangup(){}})}},'59170000000')

  assert.match((await api('/campana',{nombre:'x'}))[1],/empresa/)
  assert.match((await api('/campana',{...otra,info:' '}))[1],/información/)
  const {id}=JSON.parse((await api('/campana',otra))[1])
  assert.equal(registro.campana(id).saludo,'Hola, soy de Dental Sur. ¿Podés hablar?')
  assert.equal((await api('/campana',{borrar:'base'}))[0],400)

  assert.match((await api('/start',{lista:[{tel:'70000002'},{tel:'70000000'}],campana:id}))[1],/fila 2/)
  assert.match((await api('/start',{lista:[{tel:'70000002'}],campana:'inventada'}))[1],/campaña/)
  assert.equal(llamadas.length,0)
  const [codigo,texto]=await api('/start',{lista:[{tel:'70000002',nombre:'  Ana  '},{tel:'70000003'}],campana:id})
  assert.equal(codigo,200);assert.deepEqual(JSON.parse(texto).items[0],{tel:'70000002',status:'Pendiente',nombre:'Ana',campana:id})
  assert.match((await api('/campana',{borrar:id}))[1],/pendientes/)
  await q.step(false,nada,nada);ultima.emit('connected');ultima.emit('ended')
  // Si la campaña desaparece, no se llama con el mensaje de otro cliente.
  registro.borrarCampana(id);await q.step(false,nada,nada)
  assert.deepEqual(llamadas,['59170000002']);assert.equal(q.state().items[1].status,'Revisar')
})
test('Cada llamada usa el saludo y los datos de su campaña',async()=>{
  const id=registro.guardarCampana(otra),visto=[]
  assert.equal(crearRegistro(dir,nada,a10).campana(id).empresa,'Dental Sur')
  for(const campana of [id,undefined]){
    const c=createCalls({queue:q,campana:registro.campana,ai:{live:{connect:async o=>{visto.push(o.config.systemInstruction);return {sendRealtimeInput:m=>m.text&&visto.push(m.text),close(){}}}}},context:'DATOS ARANJUEZ',log(){},acceptDelay:0})
    c.incoming({coordinator:{setExternalAudioMode(){}},hangup:async()=>{}},'l'+campana,true,null,{tel:'70000002',campana});await new Promise(r=>setTimeout(r,20));c.cerrar()
  }
  assert.match(visto[0],/asistente virtual de Dental Sur[^]*control gratis[^]*de 9 a 18/);assert.doesNotMatch(visto[0],/Aranjuez|LUKMI/)
  assert.match(visto[1],/asistente virtual de Dental Sur[^]*«Soy de Dental Sur\./)
  assert.match(visto[2],/LUKMI[^]*DATOS ARANJUEZ/);assert.ok(visto[3].includes('«'+BASE.saludo.replace('Hola, s','S')+'»'))
  assert.equal(instrucciones(null,'x'),instrucciones(BASE,'x'))
})
