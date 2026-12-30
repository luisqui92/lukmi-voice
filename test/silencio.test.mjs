import test from 'node:test'
import assert from 'node:assert/strict'
import {createStream,reset} from '../src/audio/stream.mjs'

const nada=()=>{}
// Devuelve cuánto audio recibió Gemini y cuándo juntó «umbral» ms de silencio desde que el contacto calló.
function charla(tramas,umbral=700){
  let t=100000;const v={},f={ms:0,silencio:0,noto:null,relleno:0}
  const c={id:'x',v,stats:{global:0,idDistinto:0,formato:0,validos:0},start:t,report:t,prev:t,lag:0,rx:0,out:0,tx:0,peak:0,live:{},saluda:0,pre:[]};reset(c)
  const s=createStream({getCurrent:()=>c,now:()=>t,finish:nada,log:nada,haciaGemini:p=>{const b=Buffer.alloc(p.length*2);p.forEach((x,i)=>b.writeInt16LE(Math.round(x*32767),i*2));return b.toString('base64')},
    send:(_,m)=>{if(!m.audio)return;const b=Buffer.from(m.audio.data,'base64'),ms=b.length/32,mudo=b.every(x=>!x);f.ms+=ms;f.silencio=mudo?f.silencio+ms:0;if(f.silencio>=umbral)f.noto??=t}})
  const ini=t;let fin=t
  for(const [ms,lista] of tramas){t+=ms;for(const [largo,voz] of lista){s.inbound(v,'x',new Float32Array(largo*16).fill(voz));if(voz)fin=t}s.tick(c)}
  return {...f,real:t-ini,tardo:f.noto&&f.noto-fin}
}
const rep=(n,x)=>Array.from({length:n},()=>x),voz=[60,[[60,.5]]],dtx=[60,[[10,0]]]
test('Al callarse el contacto, Gemini recibe el silencio en tiempo real y no seis veces más lento',()=>{
  const r=charla([...rep(10,voz),...rep(120,dtx)])
  assert.ok(r.tardo>=600&&r.tardo<=900,'tardó '+r.tardo)
})
test('No agrega nada mientras habla, aunque los paquetes lleguen a los saltos o en pedazos de 10 ms',()=>{
  const seguido=charla(rep(50,voz));assert.equal(seguido.ms,3000)
  const pedazos=charla(rep(50,[60,rep(6,[10,.5])]));assert.equal(pedazos.ms,3000)
  const saltos=charla(Array.from({length:50},(_,i)=>[i%2?20:100,[[60,.5]]]));assert.equal(saltos.ms,3000)
  const bajito=charla(rep(50,[60,rep(6,[10,.01])]));assert.equal(bajito.ms,3000)
})
test('No gasta silencio de más cuando hace rato que nadie habla, ni antes de la primera palabra',()=>{
  const r=charla([...rep(10,voz),...rep(500,dtx)]);assert.ok(r.ms<600+4200+26000/6,'envió '+r.ms)
  assert.equal(charla(rep(50,dtx)).ms,500)
})
