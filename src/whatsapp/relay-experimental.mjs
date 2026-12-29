import {
  registerHooks
} from 'node:module'
import {
  readFileSync
} from 'node:fs'

export const EVENTO = 'lukmi:relay-rechazado'
const archivos = {
  '/voip/relay/WaManualRelay.js': [
    // La voz del contacto entra por el relay con token 0. Si rechaza el registro, la llamada será muda.
    ['this.rejectedModes.add(`${relayInfo.ip}|${conn.mode}`);', "this.rejectedModes.add(`${relayInfo.ip}|${conn.mode}`);\n    if (relayInfo.authTokenId === '0') this.emit('relay_rechazado');"],
    ["this.logger.info('[RELAY] allocate accepted'", "this.logger.warn('[RELAY] allocate accepted'"]
  ],
  '/voip/call/WaCallMediaSession.js': [
    ["this.sctpRelay.on('relay_connected', () => {", `this.sctpRelay.on('relay_rechazado', () => process.emit('${EVENTO}', this.info.callId));
        this.sctpRelay.on('relay_connected', () => {`],
    ['cleanup() {\n        this.audioEngine.setOnAudioFinished(null);', `cleanup() {
        console.log('DIAG RX', JSON.stringify({ relay: this.relayPacketCount, stun: this.stunResponseCount, audio: this.audioRecvCount, errores: this.srtpErrorCount, eco: this.selfEchoCount, enviado: this.audioSendCount }));
        this.audioEngine.setOnAudioFinished(null);`]
  ]
}

// Devuelve null si la versión instalada no coincide con la esperada.
export function modificar(ruta, src) {
  for (const [antes, despues] of archivos[ruta]) {
    if (src.split(antes).length !== 2) return null
    src = src.replace(antes, () => despues)
  }
  return src
}

export function activarRelayExperimental(log, rechazada) {
  process.on(EVENTO, id => {
    if (rechazada(id)) log('RELAY rechazado antes de atender, se corta y se vuelve a marcar')
  })
  registerHooks({
    load(url, ctx, next) {
      const ruta = Object.keys(archivos).find(r => url.endsWith(r))
      if (!ruta) return next(url, ctx)
      const nombre = ruta.split('/').pop()
      const source = modificar(ruta, readFileSync(new URL(url), 'utf8'))
      if (!source) {
        log('RELAY experimental 4 NO aplicado, versión distinta', nombre)
        return next(url, ctx)
      }
      log('RELAY experimental 4 activo', nombre)
      return {
        format: 'module',
        source,
        shortCircuit: true
      }
    }
  })
}
