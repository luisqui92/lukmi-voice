import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'

const target='/voip/call/WaCallMediaSession.js'
const marker=/cleanup\(\)\s*\{\s*this\.audioEngine\.setOnAudioFinished\(null\);/g
registerHooks({load(url,ctx,next){
  if(!url.endsWith(target))return next(url,ctx)
  const src=readFileSync(new URL(url),'utf8')
  if(src.match(marker)?.length!==1)throw Error('Motor incompatible')
  const source=src.replace(marker,m=>m+`
    console.log('DIAG RX',JSON.stringify({
      relay:this.relayPacketCount,stun:this.stunResponseCount,
      audio:this.audioRecvCount,errores:this.srtpErrorCount,
      eco:this.selfEchoCount,enviado:this.audioSendCount
    }));
  `)
  console.log('DIAG activo')
  return {format:'module',source,shortCircuit:true}
}})
await import('../src/main.mjs')
