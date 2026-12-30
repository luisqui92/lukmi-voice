import test from 'node:test'
import assert from 'node:assert/strict'
import {crearMuestra} from '../src/gemini/muestra.mjs'

function crear({ocupada=()=>false,mudo}={}){
  const x={configs:[],cerradas:0,textos:[]}
  x.pedir=crearMuestra({espera:40,ocupada,haciaWhatsApp:b=>new Float32Array(Math.floor(b.length/3)).fill(.5),ai:{live:{connect:async o=>{
    x.configs.push(o);return {close(){x.cerradas++},sendRealtimeInput(m){x.textos.push(m.text);if(mudo)return
      o.callbacks.onmessage({serverContent:{modelTurn:{parts:[{inlineData:{data:Buffer.alloc(600,1).toString('base64')}}]}}});o.callbacks.onmessage({serverContent:{turnComplete:true}})}}
  }}}})
  return x
}
test('La muestra pura no lleva nuestras indicaciones, y la otra pasa por el mismo conversor',async()=>{
  const x=crear(),a=await x.pedir({voz:'Kore',pura:true}),b=await x.pedir({voz:'Kore'})
  assert.deepEqual([a.readUInt32LE(24),a.length,b.readUInt32LE(24),b.length],[24000,644,16000,444])
  assert.equal(x.configs[0].config.systemInstruction,undefined);assert.match(x.configs[1].config.systemInstruction,/LUKMI/)
  assert.equal(x.configs[0].config.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName,'Kore');assert.equal(x.cerradas,2)
})
test('No se pide durante una llamada, ni con otra voz, ni queda trabada si Gemini no responde',async()=>{
  await assert.rejects(crear({ocupada:()=>true}).pedir({voz:'Kore'}),/llamada en curso/)
  const x=crear({mudo:true});await assert.rejects(x.pedir({voz:'otra'}),/Elige/)
  const p=x.pedir({voz:'Kore'});await assert.rejects(x.pedir({voz:'Kore'}),/preparando/);await assert.rejects(p,/tardó/)
  await assert.rejects(x.pedir({voz:'Kore'}),/tardó/);assert.equal(x.cerradas,2)
})
