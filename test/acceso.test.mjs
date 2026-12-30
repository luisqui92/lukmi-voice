import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {request} from 'node:http'
import {execFileSync} from 'node:child_process'
import {chmodSync,existsSync,mkdtempSync,readFileSync,statSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {serve} from '../src/panel/server.mjs'
import {leerAcceso} from '../src/panel/acceso.mjs'

const dir=()=>mkdtempSync(join(tmpdir(),'lukmi-')),H='lukmi.tail1.ts.net',yo='yo@ejemplo.com'
async function panel(t,acceso){
  const s=serve(0,acceso);await once(s,'listening');t.after(()=>s.close());const port=s.address().port
  return Object.assign((path,headers,method='GET')=>new Promise((si,no)=>{const r=request({port,host:'127.0.0.1',path,method,headers},x=>{let b='';x.on('data',d=>b+=d).on('end',()=>si([x.statusCode,b]))});r.on('error',no);r.end(method==='POST'?'null':undefined)}),{port})
}
test('Por Tailscale entra solo el dueño, y el túnel sigue igual',async t=>{
  const p=await panel(t,{host:H,usuario:yo}),login={host:H,'tailscale-user-login':yo}
  const [n,html]=await p('/',login);assert.equal(n,200);const token=html.match(/const token='(\w+)'/)[1]
  assert.equal((await p('/',{host:'127.0.0.1:'+p.port}))[0],200)
  for(const h of [{host:H},{host:H,'tailscale-user-login':'otro@ejemplo.com'},{host:'otro.ts.net','tailscale-user-login':yo},{host:H,'tailscale-funnel-request':'?1'},{host:'100.92.0.1:8176','tailscale-user-login':yo}])assert.deepEqual(await p('/',h),[400,''])
  const post=(h,o,k=token)=>p('/state',{...h,origin:o,'x-panel':k},'POST').then(r=>r[0])
  assert.equal(await post(login,'https://'+H),200);assert.equal(await post({host:'127.0.0.1:'+p.port},'http://127.0.0.1:'+p.port),200)
  assert.equal(await post(login,'https://malo.com'),400);assert.equal(await post(login,'http://'+H),400);assert.equal(await post(login,'https://'+H,'x'),400);assert.equal(await post({host:H},'https://'+H),400)
})
test('Sin configurar o con el archivo dañado, solo se entra por el túnel',async t=>{
  const d=dir(),f=join(d,'panel.json'),avisos=[];assert.equal(leerAcceso(f,x=>avisos.push(x)),null);assert.equal(avisos.length,0)
  for(const x of ['{','{"host":"malo.com","usuario":"a"}',`{"host":"${H}"}`,`{"host":"${H}","usuario":""}`,'null']){writeFileSync(f,x);assert.equal(leerAcceso(f,x=>avisos.push(x)),null)}
  assert.equal(avisos.length,5);const p=await panel(t,null);assert.equal((await p('/',{host:H,'tailscale-user-login':yo}))[0],400)
})
function abrir({serve='{}',ss='',self={},uid=1}={}){
  const d=dir(),b=(n,x)=>{writeFileSync(join(d,n),'#!/bin/bash\n'+x);chmodSync(join(d,n),0o755)}
  writeFileSync(join(d,'st'),JSON.stringify({Self:{DNSName:'Lukmi.tail1.ts.net.',UserID:7,...self},User:{7:{LoginName:yo}}}))
  b('sudo','exec "$@"');b('id','echo '+uid*1000);b('ss',`echo '${ss}'`)
  b('tailscale',`case "$*" in "serve status --json") echo '${serve}';; "status --json") cat ${d}/st;; *) echo "$*" >> ${d}/hecho;; esac`)
  let salida='',ok=true;try{salida=execFileSync('bash',['scripts/abrir-panel.sh'],{env:{...process.env,PATH:d+':'+process.env.PATH,LUKMI_DATOS:join(d,'datos')}})+''}catch(e){ok=false;salida=e.stdout+''}
  const f=join(d,'datos/panel.json');return {ok,salida,f,hecho:existsSync(join(d,'hecho'))?readFileSync(join(d,'hecho'),'utf8').trim():''}
}
test('El guion abre el panel para el dueño y no pisa otro sitio',()=>{
  const a=abrir();assert.ok(a.ok,a.salida);assert.equal(a.hecho,'serve --bg --https=443 http://127.0.0.1:8176');assert.match(a.salida,/https:\/\/lukmi\.tail1\.ts\.net/)
  assert.deepEqual(leerAcceso(a.f,()=>{}),{host:H,usuario:yo});assert.equal(statSync(a.f).mode&0o777,0o600)
  const b=abrir({serve:'{"TCP":{"443":{"HTTPS":true}},"Web":{"x:443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:8176"}}}}}',ss:'LISTEN 100.1.1.1:443 *'});assert.ok(b.ok);assert.equal(b.hecho,'')
  for(const x of [{serve:'{"TCP":{"443":{"HTTPS":true}}}'},{ss:'LISTEN 0 511 0.0.0.0:443 0.0.0.0:*'},{self:{Tags:['tag:x']}},{self:{UserID:9}},{uid:0}]){const c=abrir(x);assert.equal(c.ok,false);assert.equal(existsSync(c.f),false)}
})
