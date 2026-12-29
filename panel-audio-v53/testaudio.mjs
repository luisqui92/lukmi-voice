import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
let events,voip,callbacks,inputs=[],blocks=[],closedCount=0;
const makeWASocket=()=>({ev:events=new EventEmitter()});
const fetchLatestBaileysVersion=async()=>({}), useMultiFileAuthState=async()=>({state:{creds:{me:{}}},saveCreds(){}});
class Voip extends EventEmitter{
 constructor(){super();voip=this;this.coordinator={setExternalAudioMode(){},feedLiveAudio(id,b){blocks.push(b)}}}
 listen(){} acceptCall(){} hangup(){}
}
const haciaGemini=()=>'',haciaWhatsApp=a=>new Float32Array(a.length).fill(1);
const ai={live:{async connect(o){callbacks=o.callbacks;await wait(25);return{sendRealtimeInput:i=>inputs.push(i),close(){closedCount++}}}}};
const execFileSync=()=>'',wait=t=>new Promise(r=>setTimeout(r,t));
import {crearCola} from './cola.mjs'
const queue=crearCola()
const logger={level:'silent',child(){return this},trace(){},debug(){},info(){},warn(){},error(){},fatal(){}};
const log=(...a)=>console.log('V5.3',...a);
const now=()=>performance.now();
const seen=new Set();
let current=null;
const db=()=>execFileSync('sqlite3',['-readonly','database/asistente.db','SELECT clave,valor FROM conocimiento;'],{encoding:'utf8',timeout:2000});
const context=db();
function reset(c){c.q=[];c.pos=0;c.n=0;c.ready=false}
function finish(c,reason,hang=true){
  if(current!==c)return;
  if(c.outgoing&&!['despedida','4 minutos','WhatsApp','cierre'].includes(reason))queue.pause();
  if(c.tap)c.manager.off('call_inbound_audio',c.tap);
  log('RX',JSON.stringify(c.stats));
  if(c.direct)c.call?.off?.('inbound_audio',c.direct);
  if(c.outgoing&&!c.firstRx&&now()-c.start>=5000)queue.noAudio()
  current=null;
  clearInterval(c.clock);
  clearTimeout(c.limit);
  clearTimeout(c.bye);
  clearTimeout(c.retry);
  clearTimeout(c.watch);
  c.gen++;
  try{c.live?.close()}catch{}
  reset(c);
  log('FIN',reason,Math.round((now()-c.start)/1000),'s');
  if(hang)Promise.resolve().then(()=>c.v.hangup(c.id)).catch(()=>log('ERROR colgar'));
}
function send(c,input){
  if(!c.live||c.salida)return;
  try{c.live.sendRealtimeInput(input)}catch{recover(c,c.gen,'envío')}
}
function recover(c,g,reason){
  if(current!==c||g!==c.gen)return;
  clearTimeout(c.watch);
  c.gen++;
  const old=c.live;
  c.live=null;
  try{old?.close()}catch{}
  reset(c);
  log('GEMINI cierre',reason);
  if(c.salida||c.closing||c.retries++)return finish(c,'Gemini no disponible');
  c.retry=setTimeout(()=>connect(c),600);
}
async function connect(c){
  if(current!==c)return;
  const g=++c.gen;let frase="";
  const valid=()=>current===c&&g===c.gen;
  c.watch=setTimeout(()=>recover(c,g,'tiempo de conexión'),10000);
  try{
    const live=await ai.live.connect({
      model:'gemini-3.8-live',
      config:{
        responseModalities:['AUDIO'],
        speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:'Aoede'}}},
        outputAudioTranscription:{},systemInstruction:'Sos la asistente virtual de LUKMI. Usá español latinoamericano natural. Respondé primero a lo que te preguntan en una o dos frases. Escuchá cambios de tema. Si te interrumpen, atendé la nueva pregunta. Si falta un dato, decilo brevemente y ofrecé una alternativa útil. No inventes precios, ubicaciones ni gestiones. Saluda una sola vez. No anuncies el tiempo. Despedite solo cuando te lo pidan o se indique el cierre. Respondé en una frase corta y hacé como máximo una pregunta. Para contacto, no pidas teléfono ni correo por voz. Si te ofrecen datos, explicá que por llamada no podés registrar solicitudes y sugerí escribir por WhatsApp a este mismo número. No prometas seguimiento. Solo está confirmada Paseo Aranjuez. No afirmes que es la única. Cuando el cliente se despida claramente o recibas la orden de cierre, respondé únicamente: Gracias por tu tiempo. ¡Hasta luego! Reservá esta frase para el cierre. Si solo agradece, cita una despedida o sigue preguntando, continuá. Datos de LUKMI:\n'+context
      },
      callbacks:{
        onopen:()=>{if(valid())log('GEMINI abierto')},
        onerror:()=>recover(c,g,'error'),
        onclose:e=>recover(c,g,Number(e?.code)||0),
        onmessage:m=>{
          if(!valid())return;
          const s=m.serverContent;
          if(!s||c.finalizado)return;
          if(s.interrupted&&!c.salida)frase='';
          if(s.interrupted&&c.salida)return;
          frase=(frase+(s.outputTranscription?.text||'')).slice(-300);
          const texto=frase.toLowerCase().replace(/[^a-z]/g,'');
          if(!c.salida&&/^graciasportutiempo.{0,24}hastaluego$/.test(texto)){
            c.salida=now();
            clearTimeout(c.bye);
            log('DESPEDIDA');
          }
          if(s.turnComplete){
            frase='';
            if(c.salida)c.finalizado=true;
          }
          if(s.interrupted){reset(c);log('INTERRUPCIÓN');return}
          for(const p of s.modelTurn?.parts??[]){
            if(!p.inlineData?.data)continue;
            const pcm=haciaWhatsApp(Buffer.from(p.inlineData.data,'base64'));
            if(!pcm.length)continue;
            if(c.n+pcm.length>16000*45)return finish(c,'cola excesiva');
            if(!c.n)c.first=now();
            c.q.push(pcm);
            c.n+=pcm.length;
            c.out+=pcm.length;c.outTotal=true;
          }
          if(s.turnComplete){if(c.outgoing&&c.outTotal)c.turnDone=true;c.ready=true;log('TURNO terminado')}
        }
      }
    });
    if(!valid()){live.close();return}
    clearTimeout(c.watch);
    c.live=live;
    if(c.closing)return finish(c,'cierre');
    if(c.greeted)send(c,{text:'Se recuperó el audio. Sin saludar, pedí que repitan la última frase.'});
    else{
      c.greeted=true;
      if(c.outgoing)send(c,{text:'Es una llamada saliente. Decí: Hola, soy la asistente virtual de LUKMI. Te llamo por la publicidad en Paseo Aranjuez. ¿Tenés un momento? Esperá. Si no le interesa, respetá su decisión y despedite.'});
      else send(c,{text:'Decí exactamente esto y escuchá: ¡Hola! Soy la asistente virtual de LUKMI. ¿Cómo estás?'});
    }
    for(const a of c.pre.splice(0))send(c,{audio:a});
  }catch{recover(c,g,'conexión')}
}
function tick(c){
  if(current!==c)return;
  const t=now();
  if(c.outgoing&&!c.firstRx){
    if(c.turnDone&&c.started&&!c.n&&c.waitFrom==null){
      c.waitFrom=t;
      log('SALUDO enviado ms',Math.round(t-c.start),'espera 15 s');
    }
    if(c.waitFrom==null&&t-c.start>=30000&&!c.n){
      if(!c.started)return finish(c,'sin saludo');
      c.waitFrom=t;
      log('Sin fin de turno, espera 15 s');
    }
  }
  if(c.outgoing&&!c.firstRx&&c.waitFrom!=null&&t-c.waitFrom>=15000){
    queue.noAudio()
    return finish(c,'SIN AUDIO ENTRANTE · lista pausada')
  }
  if(c.salida&&!c.n&&(c.finalizado||t-c.salida>5000)){
    c.drenado??=t;
    if(t-c.drenado>=800)return finish(c,'despedida');
    return;
  }
  delete c.drenado;
  c.lag=Math.max(c.lag,t-c.prev-60);
  c.prev=t;
  if(t-c.report>=2000){
    log('t',Math.round((t-c.start)/1000),'s entrada_ms',Math.round(c.rx/16),'pico',c.peak.toFixed(3),'gemini_ms',Math.round(c.out/16),'enviado_ms',Math.round(c.tx/16),'cola_ms',Math.round(c.n/16),'atraso_ms',Math.round(c.lag));
    c.report=t;c.rx=c.out=c.tx=c.peak=c.lag=0;
  }
  if(c.live&&c.last&&t-c.last>1050&&!c.paused){
    c.paused=true;
    log('PAUSA sin paquetes');
    send(c,{audioStreamEnd:true});
  }
  if(c.offline&&t-Math.max(c.offline,c.last)>8000)return finish(c,'WhatsApp sin audio');
  if(c.live&&c.voice&&t-c.voice<900&&t-c.last>150&&t-c.filled>=60){
    const ms=Math.min(180,Math.floor((t-c.filled)/60)*60);
    c.filled+=ms;
    send(c,{audio:{data:Buffer.alloc(ms*32).toString('base64'),mimeType:'audio/pcm;rate=16000'}});
  }
  if(!c.started&&t-c.start<5000&&(!c.firstRx||t-c.firstRx<240))return;
  if(!c.n||(!c.ready&&c.n<960&&t-c.first<120))return;
  if(!c.started){c.started=true;log('INICIO AUDIO ms',Math.round(t-c.start))}
  if(c.voice){log('DESDE PICO ms',Math.round(t-c.voice));c.voice=0}
  const block=new Float32Array(960);
  let i=0;
  while(c.n&&i<960){
    const q=c.q[0],k=Math.min(960-i,q.length-c.pos);
    block.set(q.subarray(c.pos,c.pos+k),i);
    c.pos+=k;i+=k;c.n-=k;
    if(c.pos===q.length){c.q.shift();c.pos=0}
  }
  if(!c.n)c.ready=false;
  try{
    const result=c.v.coordinator.feedLiveAudio(c.id,block);
    result?.catch?.(()=>finish(c,'error de salida'));
    c.tx+=i;
  }catch{finish(c,'error de salida')}
}
async function incoming(v,id,outgoing=false,call=null){
  if(outgoing&&(current||!id||seen.has(id)))throw Error('línea ocupada');
  if(!id||current||seen.has(id))return;
  seen.add(id);setTimeout(()=>seen.delete(id),600000).unref();
  const c=current={v,id,outgoing,pre:[],gen:0,retries:0,start:now(),last:0,rx:0,out:0,tx:0,peak:0,lag:0};
  reset(c);
  c.stats={global:0,directa:0,motor:0,idDistinto:0,formato:0,validos:0};
  c.call=call
  const manager=v.coordinator?.manager;
  if(outgoing&&typeof manager?.on==='function'&&typeof manager.off==='function'){
    c.manager=manager;
    c.tap=(arg,pcm)=>{
      if(current!==c)return;
      const key=typeof arg==='string'?arg:arg?.callId??arg?.id;
      if(key!==id){c.stats.motor++;c.stats.idDistinto++;return}
      inbound(v,id,pcm??arg?.pcm,'motor');
    };
    manager.on('call_inbound_audio',c.tap);
    log('Monitor motor activo');
  }else if(outgoing)log('Monitor motor no disponible');
  if(call){
    c.direct=(arg,pcm)=>{if(current===c)inbound(v,id,arg?.pcm??(ArrayBuffer.isView(arg)?arg:pcm),'directa')}
    call.on('inbound_audio',c.direct)
  }
  try{
    c.limit=setTimeout(()=>finish(c,'espera al aceptar'),15000);
    await new Promise(r=>setTimeout(r,500));
    if(current!==c)return;
    if(!outgoing)await v.acceptCall(id);
    if(current!==c)return;
    clearTimeout(c.limit);
    c.start=c.report=c.prev=now();
    c.limit=setTimeout(()=>finish(c,'4 minutos'),240000);
    c.bye=setTimeout(()=>{
      c.closing=true;
      send(c,{text:'Cierre de la llamada. Despedite una sola vez en una frase corta.'});
    },230000);
    log('ACEPTADA',outgoing?'saliente':'entrante');
    v.coordinator.setExternalAudioMode(id,true);
    c.clock=setInterval(()=>tick(c),60);
    await connect(c);
  }catch{finish(c,'error al aceptar o activar audio')}
}
function inbound(v,arg,audio,source='global'){
  const c=current;
  if(!c||c.v!==v)return;
  c.stats[source]++;
  const id=typeof arg==='string'?arg:arg?.callId??arg?.call?.callId;
  if(id&&id!==c.id){c.stats.idDistinto++;return}
  const pcm=audio?.pcm??audio??arg?.pcm??arg;
  if(!pcm?.length||typeof pcm.some!=='function'){
    if(!c.stats.formato++)log('Formato RX',source,typeof pcm,pcm?.constructor?.name);
    return;
  }
  if(c.source&&c.source!==source&&now()-c.last<1500)return;
  if(c.source!==source){c.source=source;log('ENTRADA',source)}

  if(c.paused)log('ENTRADA recuperada');
  c.stats.validos++;c.last=now();
  c.firstRx??=c.last;
  c.filled=c.last;
  if(pcm.some(x=>Math.abs(x)>0.035))c.voice=c.last;c.paused=false;c.rx+=pcm.length;
  for(const x of pcm)c.peak=Math.max(c.peak,Math.abs(x));
  const a={data:haciaGemini(pcm),mimeType:'audio/pcm;rate=16000'};
  if(c.live)send(c,{audio:a});
  else{c.pre.push(a);if(c.pre.length>30)c.pre.shift()}
}
let call
const v=new Voip()
v.coordinator.manager=new EventEmitter()
v.call=async n=>call=Object.assign(new EventEmitter(),{callId:n})
v.hangup=()=>call.emit('ended')
queue.online(v,'59170000000')
queue.start(['70000001','70000002','70000003','70000004','70000005'])
const step=()=>queue.step(!!current,(v,id,call)=>incoming(v,id,true,call),(v,id)=>{if(current?.id===id)finish(current,'WhatsApp',false)})
const pcm=new Float32Array(960)
for (const src of ['global','directa','motor','ninguna']){
 await step();call.emit('connected');await wait(565)
 assert.ok(current.live)
 if(src==='ninguna'){
  current.start-=15500;tick(current);assert.ok(current)
  callbacks.onmessage({serverContent:{turnComplete:true,modelTurn:{parts:[{inlineData:{data:Buffer.alloc(1920).toString('base64')}}]}}})
  tick(current);assert.equal(current.waitFrom,undefined)
  tick(current);assert.equal(current.waitFrom,undefined)
  tick(current);assert.ok(current.waitFrom)
  current.waitFrom-=14800;tick(current);assert.ok(current)
  current.waitFrom-=300;tick(current);await wait(5)
  assert.equal(queue.state().run,false);assert.equal(queue.state().items[3].status,'Sin audio')
  assert.equal(queue.state().items[4].status,'Pendiente')
 }else{
  if(src==='motor'){
   v.coordinator.manager.emit('call_inbound_audio',{callId:'otro'},pcm)
   assert.equal(current.rx,0)
   v.coordinator.manager.emit('call_inbound_audio',{callId:call.callId},pcm)
  }
  if(src==='global')inbound(v,call.callId,pcm)
  call.emit('inbound_audio',pcm)
  if(src==='directa')inbound(v,call.callId,pcm)
  assert.equal(current.source,src);assert.equal(current.rx,960)
  call.emit('ended')
 }
 assert.equal(v.coordinator.manager.listenerCount("call_inbound_audio"),0);assert.equal(current,null);assert.equal(call.listenerCount('inbound_audio'),0)
}
console.log('OK audio')
