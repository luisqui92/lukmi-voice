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
    // Puente entre relays: el registro lleva la dirección del relay que usa el contacto.
    ['id: this.makeConnectionId(relay.ip, port, relay.authTokenId),', "id: this.makeConnectionId(relay.ip, port, relay.puente ? relay.authTokenId + '-puente' : relay.authTokenId),\n      puente: relay.puente,"],
    ['const target = this.resolveRelayTarget(conn, relayInfo);', `if (relayInfo.puente) {
      conn.allocateCandidates = [{ form: 'exact', ...relayInfo.puente }];
      return conn.allocateCandidates;
    }
    const target = this.resolveRelayTarget(conn, relayInfo);`],
    ['if (this.destroyed) {\n      return;\n    }\n    const conn = this.getOrCreateConnection(relayInfo);', 'if (this.destroyed || this.failedRelays.has(relayInfo.id)) {\n      return;\n    }\n    const conn = this.getOrCreateConnection(relayInfo);'],
    ['  setAllocateBuilder(builder) {', `  async agregarPuente(relays) {
    for (const relay of relays.filter((r) => r.puente)) {
      const id = this.makeConnectionId(relay.ip, relay.port, relay.authTokenId);
      const conn = this.connections.get(id);
      this.failedRelays.add(id);
      this.relayMap.delete(id);
      this.connections.delete(id);
      if (!conn) continue;
      clearTimeout(conn.retryTimer);
      this.closePeerObjects(conn);
      conn.state = ConnectionState.Failed;
    }
    // El último queda en reserva y entra si otro es rechazado.
    this.maxActiveRelays = this.relayMap.size + relays.length - 1;
    await this.configureRelays(relays);
  }

  setAllocateBuilder(builder) {`],
    ["this.logger.info('[RELAY] allocate accepted'", "this.logger.warn('[RELAY] allocate accepted'"]
  ],
  // Solo registro. No se imprimen claves, tokens ni números.
  '/voip/call/WaCallMediaSession.js': [
    ["const { relays, participantJids, uuid, selfPid, peerPid, hbhKey } = parseRelayFromAck(node);\n        if (relays.length > 0) {\n            this.info.relayData", `const { relays, participantJids, uuid, selfPid, peerPid, hbhKey } = parseRelayFromAck(node);
        console.log('DIAG relays', JSON.stringify(relays.map((r) => ({ nombre: r.relayName, ip: r.ip, puerto: r.port, id: r.relayId, token: r.authTokenId, protocolo: r.protocol, fna: r.isFna, rtt: r.c2rRtt, auth: !!r.authToken, raw: !!r.rawToken }))));
        if (relays.length > 0) {
            this.info.relayData`],
    ['this.announcedRelayNames.add(name);', "this.announcedRelayNames.add(name);\n            console.log('DIAG anunciado', name, ep.ip, ep.c2rRtt ?? '');"],
    ["const teNodes = getNodeChildrenByTag(inner, 'te');", `const teNodes = getNodeChildrenByTag(inner, 'te');
        for (const te of teNodes) {
            const nombre = te.attrs?.relay_name;
            const dir = te.content;
            const v4 = dir instanceof Uint8Array && (dir.length === 6 || dir.length === 24);
            const destino = v4 ? { ip: dir.slice(0, 4).join('.'), port: (dir[4] << 8) | dir[5] } : null;
            if (nombre) console.log('DIAG contacto', nombre, JSON.stringify({ latencia: te.attrs.latency, campos: Object.keys(te.attrs), bytes: dir?.length, destino }));
            const propios = this.info.relayData?.endpoints ?? [];
            if (!nombre || !destino?.port || this.info.direction !== CallDirection.Outgoing || propios.some((ep) => ep.relayName === nombre)) continue;
            const v4s = this.selectRelayEndpoints(propios);
            const origen = v4s.find((ep) => [...this.sctpRelay.rejectedModes].some((m) => m.startsWith(ep.ip + '|')));
            const otro = v4s.find((ep) => origen && ep.authTokenId !== origen.authTokenId);
            if (!origen || !otro) { console.log('DIAG puente no aplicable'); continue; }
            const directo = { ...destino, relayName: nombre, name: nombre, c2rRtt: undefined, addressBytes: new Uint8Array(dir.slice(0, 6)) };
            propios.push({ ...origen, ...directo });
            console.log('DIAG puente', origen.relayName, '->', nombre);
            this.sctpRelay.agregarPuente([
                { ...origen, name: origen.relayName, puente: destino },
                { ...origen, ...directo },
                { ...otro, ...directo }
            ]).catch((e) => console.log('DIAG puente error', e?.message));
        }`],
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
        log('RELAY experimental 3 NO aplicado, versión distinta', nombre)
        return next(url, ctx)
      }
      log('RELAY experimental 3 activo', nombre)
      return {
        format: 'module',
        source,
        shortCircuit: true
      }
    }
  })
}
