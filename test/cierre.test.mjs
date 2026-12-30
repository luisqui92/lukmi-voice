import test from 'node:test'
import assert from 'node:assert/strict'
import {createStream,reset} from '../src/audio/stream.mjs'
import {createLive} from '../src/gemini/live.mjs'
import {sobreContacto} from '../src/gemini/apertura.mjs'

const nada=()=>{}
// Reloj simulado: avanza de a 60 ms, como en una llamada.
function llamada({ruido=0,responde=()=>{}}={}){
  let t=100000;const f={fin:null,textos:[],seg:()=>(t-100000)/1000}
  const c=f.c={outgoing:true,start:t,report:t,prev:t,lag:0,rx:0,out:0,tx:0,peak:0,live:{},saluda:0,v:{coordinator:{feedLiveAudio:nada}}};reset(c)
  const s=createStream({getCurrent:()=>f.fin?null:c,now:()=>t,send:(_,m)=>{if(m.text){f.textos.push([f.seg(),m.text]);responde(f,m.text)}},finish:(_,m)=>{f.fin=[f.seg(),m]},log:nada,haciaGemini:()=>Buffer.alloc(2)})
  f.hablar=ms=>{c.q.push(new Float32Array(ms*16));c.n+=ms*16}
  f.avanzar=(ms,cada=nada)=>{for(let i=0;i<ms/60&&!f.fin;i++){t+=60;c.last=t;c.firstRx??=t;if(ruido)c.fuerte=t;cada(f,t);s.tick(c)}}
  return f
}
const contesta=(f,x)=>{f.hablar(1200);if(/Gracias/.test(x)){f.c.salida=1;f.c.finalizado=true}}
test('Si nadie responde pregunta una vez, se despide y corta',()=>{
  const f=llamada({responde:contesta});f.hablar(2000);f.avanzar(90000)
  assert.deepEqual(f.textos.map(x=>/Sigues ahí/.test(x[1])),[true,false]);assert.equal(f.fin[1],'despedida')
  assert.ok(f.textos[0][0]>13&&f.fin[0]<30,JSON.stringify([f.textos,f.fin]))
})
test('Con ruido de fondo continuo también corta, aunque Gemini no conteste',()=>{
  const a=llamada({ruido:1,responde:contesta});a.hablar(2000);a.avanzar(90000);assert.ok(a.textos[0][0]>19&&a.fin[0]<36,JSON.stringify([a.textos,a.fin]))
  const b=llamada();b.hablar(2000);b.avanzar(90000);assert.equal(b.textos.length,2);assert.equal(b.fin[1],'despedida')
})
test('No interrumpe a quien habla mucho, y si vuelve a hablar empieza de cero',()=>{
  const f=llamada({ruido:1,responde:contesta});f.hablar(1000);f.avanzar(60000,(f,t)=>{f.c.oyo=t});assert.equal(f.textos.length,0);assert.equal(f.fin,null)
  const g=llamada({responde:contesta});g.hablar(1000);g.avanzar(15000);assert.equal(g.textos.length,1)
  g.avanzar(1000,(g,t)=>{g.c.oyo=t});g.avanzar(11000);assert.equal(g.textos.length,1);g.avanzar(2000);assert.match(g.textos[1][1],/Sigues ahí/);assert.equal(g.fin,null)
})
test('No se mete en el saludo, en la despedida ni antes de hablar',()=>{
  for(const x of [{saluda:1e9},{salida:1e9},{closing:true}]){const f=llamada();f.hablar(500);f.avanzar(1000);Object.assign(f.c,x);f.avanzar(11000);assert.equal(f.textos.length,0)}
  const f=llamada();f.avanzar(60000);assert.equal(f.textos.length,0)
})
async function dicho(...frases){
  let cb;const c={outgoing:true,q:[],n:0,gen:0,retries:0,dialogo:[]}
  const g=createLive({ai:{live:{connect:async o=>{cb=o.callbacks;return {sendRealtimeInput:nada,close:nada}}}},context:'',log:nada,getCurrent:()=>c,now:()=>5,finish:nada,haciaWhatsApp:()=>new Float32Array(0)})
  await g.connect(c);for(const x of frases)cb.onmessage({serverContent:{outputTranscription:{text:x}}})
  clearTimeout(c.watch);return !!c.salida
}
test('Corta al prometer que vuelve a llamar, y no por una frase normal',async()=>{
  assert.equal(await dicho('Listo, te llamo en ','cinco minutos. Gracias por tu tiempo. ¡Hasta luego!'),true)
  for(const x of ['Perfecto, te llamo en cinco minutos. ¡Hasta luego!','Claro, te vuelvo a llamar a las tres. ¡Adiós!','Gracias por tu tiempo. ¡Hasta luego!'])assert.equal(await dicho(x),true,x)
  for(const x of ['Hola, Alejandra. Me pediste que te llamara a esta hora. ¿Tienes un momento?','¿Te llamo en cinco minutos?','Te llamo por la publicidad en Paseo Aranjuez.'])assert.equal(await dicho(x),false,x)
  assert.match(sobreContacto({ahora:Date.now(),horario:{desde:'08:00',hasta:'20:00'}}),/te llamo en cinco minutos\. Gracias por tu tiempo\. ¡Hasta luego!/)
})
