import {
  registerHooks
} from 'node:module'
import {
  readFileSync
} from 'node:fs'

export const EVENTO = 'lukmi:relay-rechazado'
const REAPERTURAS = 0
const archivos = {
  // Un relay de otra región nombra su token con xtoken_id. La librería lo ignora y usa el token 0, que es de otro relay: error 452.
  '/voip/relay/relay-ack.js': [
    ["const tokenId = rcNode.attrs?.token_id || '0';", `const tokenId = rcNode.attrs?.token_id || rcNode.attrs?.xtoken_id || '0';
                if (addrLength !== 18) console.log('DIAG token', JSON.stringify({ relay: rcNode.attrs?.relay_name, token: rcNode.attrs?.token_id, xtoken: rcNode.attrs?.xtoken_id, auth: rcNode.attrs?.auth_token_id, existe: rawTokens.has(tokenId), tokens: [...rawTokens.keys()].join() }));`],
    ["const tokenId = rcNode.attrs?.id || '0';", "const tokenId = rcNode.attrs?.id || String(rawTokens.size);"]
  ],
  '/voip/relay/WaManualRelay.js': [
    // La voz del contacto entra por el relay con token 0. Si rechaza el registro, la llamada será muda.
    // Se reconecta al mismo relay con otra conexión y, si nunca acepta, se avisa para volver a marcar.
    ['this.rejectedModes.add(`${relayInfo.ip}|${conn.mode}`);', "this.rejectedModes.add(`${relayInfo.ip}|${conn.mode}`);\n" + `    if (relayInfo.authTokenId === '0' && !this.destroyed) {
      conn.rechazos = (conn.rechazos ?? 0) + 1;
      let local = 0;
      try { local = conn.socket.address().port; } catch { }
      console.log('DIAG relay 0 rechazado, conexion', conn.rechazos, 'puerto', local);
      if (conn.rechazos <= ${REAPERTURAS}) {
        this.applyRoute(conn, conn.routeIndex);
        this.closePeerObjects(conn);
        conn.state = ConnectionState.Closed;
        void this.ensureConnection(relayInfo);
        return;
      }
      this.emit('relay_rechazado');
    }`],
    ["this.logger.info('[RELAY] allocate accepted'", "if (conn.relayInfo.authTokenId === '0') console.log('DIAG relay 0 aceptado, conexion', (conn.rechazos ?? 0) + 1);\n    this.logger.warn('[RELAY] allocate accepted'"]
  ],
  '/voip/call/WaCallMediaSession.js': [
    ["this.sctpRelay.on('relay_connected', () => {", `this.sctpRelay.on('relay_rechazado', () => process.emit('${EVENTO}', this.info.callId));
        this.sctpRelay.on('relay_connected', () => {`],
    ["            this.info.applyTransition({ type: 'remote_accepted' });\n            this.delegate.emitState(this.info);\n        }\n        catch { }\n        const meId", "            console.log('DIAG aviso de atendida procesado');\n            this.info.applyTransition({ type: 'remote_accepted' });\n            this.delegate.emitState(this.info);\n        }\n        catch { }\n        const meId"],
    // A veces llega la voz del contacto, pero no se procesa el aviso de que atendió.
    ['const opusPayload = rtpPacket.payload;\n            this.audioRecvCount++;', `const opusPayload = rtpPacket.payload;
            this.audioRecvCount++;
            if (this.info.isInitiator && this.info.stateData.state === CallState.Ringing) {
                this.primeraVoz ??= Date.now();
                if (this.audioRecvCount >= 5 && Date.now() - this.primeraVoz >= 1000) {
                    console.log('DIAG atendida detectada por voz');
                    this.info.applyTransition({ type: 'remote_accepted' });
                    this.info.applyTransition({ type: 'media_connected' });
                    this.startMediaFlow();
                    this.delegate.emitState(this.info);
                }
            }`],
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
        log('RELAY experimental 7 NO aplicado, versión distinta', nombre)
        return next(url, ctx)
      }
      log('RELAY experimental 7 activo', nombre)
      return {
        format: 'module',
        source,
        shortCircuit: true
      }
    }
  })
}
