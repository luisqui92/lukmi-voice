import {
  registerHooks
} from 'node:module'
import {
  readFileSync
} from 'node:fs'

const otroAceptado = '[...this.connections.values()].some((o) => o !== conn && o.allocateLocked)'
const archivos = {
  '/voip/relay/WaManualRelay.js': [
    // Un relay que rechazó el registro no se usa si ya hay otro que lo aceptó.
    ["if (this.advanceRoute(conn, 'allocate_rejected')) {", `if (${otroAceptado}) {
      this.logger.warn('[RELAY] relay rechazado descartado', { connectionId: relayInfo.id });
      if (this.activateStandbyRelay(conn)) return;
      this.failedRelays.add(relayInfo.id);
      this.relayMap.delete(relayInfo.id);
      this.connections.delete(relayInfo.id);
      this.closePeerObjects(conn);
      conn.state = ConnectionState.Failed;
      return;
    }
    if (this.advanceRoute(conn, 'allocate_rejected')) {`],
    // La librería lo da por bueno, y lo anuncia al contacto, con solo responder a los pings.
    ['if (!conn.proven && conn.answered && !conn.refused && conn.allocateResponses === 0', `const rechazado = [...this.rejectedModes].some((m) => m.startsWith(\`\${conn.relayInfo.ip}|\`)) && ${otroAceptado};
      if (!rechazado && !conn.proven && conn.answered && !conn.refused && conn.allocateResponses === 0`],
    ["this.logger.info('[RELAY] allocate accepted'", "this.logger.warn('[RELAY] allocate accepted'"]
  ],
  // Solo registro. No se imprimen claves, tokens ni números.
  '/voip/call/WaCallMediaSession.js': [
    ["const { relays, participantJids, uuid, selfPid, peerPid, hbhKey } = parseRelayFromAck(node);\n        if (relays.length > 0) {\n            this.info.relayData", `const { relays, participantJids, uuid, selfPid, peerPid, hbhKey } = parseRelayFromAck(node);
        console.log('DIAG relays', JSON.stringify(relays.map((r) => ({ nombre: r.relayName, ip: r.ip, puerto: r.port, id: r.relayId, token: r.authTokenId, protocolo: r.protocol, fna: r.isFna, rtt: r.c2rRtt, auth: !!r.authToken, raw: !!r.rawToken }))));
        if (relays.length > 0) {
            this.info.relayData`],
    ['this.announcedRelayNames.add(name);', "this.announcedRelayNames.add(name);\n            console.log('DIAG anunciado', name, ep.ip, ep.c2rRtt ?? '');"],
    ["const teNodes = getNodeChildrenByTag(inner, 'te');", "const teNodes = getNodeChildrenByTag(inner, 'te');\n        console.log('DIAG contacto', JSON.stringify(teNodes.map((n) => [n.attrs?.relay_name, Number(n.attrs?.latency) - 0x2000000])));"],
    ['this.info.electedRelayIdx = electedRelayIdx;', "this.info.electedRelayIdx = electedRelayIdx;\n            console.log('DIAG elegido', electedRelayIdx);"],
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

export function activarRelayExperimental(log) {
  registerHooks({
    load(url, ctx, next) {
      const ruta = Object.keys(archivos).find(r => url.endsWith(r))
      if (!ruta) return next(url, ctx)
      const nombre = ruta.split('/').pop()
      const source = modificar(ruta, readFileSync(new URL(url), 'utf8'))
      if (!source) {
        log('RELAY experimental 2 NO aplicado, versión distinta', nombre)
        return next(url, ctx)
      }
      log('RELAY experimental 2 activo', nombre)
      return {
        format: 'module',
        source,
        shortCircuit: true
      }
    }
  })
}
