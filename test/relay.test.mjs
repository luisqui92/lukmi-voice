import test from 'node:test'
import assert from 'node:assert/strict'
import {modificar} from '../src/whatsapp/relay-experimental.mjs'

const ruta='/voip/relay/WaManualRelay.js'
const original=`
if (this.advanceRoute(conn, 'allocate_rejected')) {}
if (!conn.proven && conn.answered && !conn.refused && conn.allocateResponses === 0) {}
this.logger.info('[RELAY] allocate accepted', {})
id: this.makeConnectionId(relay.ip, port, relay.authTokenId),
const target = this.resolveRelayTarget(conn, relayInfo);
    if (this.destroyed) {
      return;
    }
    const conn = this.getOrCreateConnection(relayInfo);
  setAllocateBuilder(builder) {
`
test('El relay experimental descarta el relay rechazado',()=>{
  const s=modificar(ruta,original)
  assert.match(s,/relay rechazado descartado/)
  assert.match(s,/!rechazado && !conn\.proven/)
  assert.match(s,/agregarPuente/)
  assert.match(s,/logger\.warn\('\[RELAY\] allocate accepted'/)
})
test('El relay experimental no toca una versión distinta',()=>{
  assert.equal(modificar(ruta,'otra versión'),null)
  assert.equal(modificar(ruta,original+original),null)
})
