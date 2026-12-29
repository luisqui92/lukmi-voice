import test from 'node:test'
import assert from 'node:assert/strict'
import {modificarRelay} from '../src/whatsapp/relay-experimental.mjs'

const original=`
if (type === 0x0113 && errorInfo?.errorCode === 452) {}
if (echoedSame || conn.allocateStage >= candidates.length - 1) {}
this.logger.info('[RELAY] allocate accepted', {})
`
test('El relay experimental aplica los tres cambios',()=>{
  const s=modificarRelay(original)
  assert.doesNotMatch(s,/echoedSame/)
  assert.match(s,/conn\.allocateStage > 0/)
  assert.match(s,/logger\.warn\('\[RELAY\] allocate accepted'/)
})
test('El relay experimental no toca una versión distinta',()=>{
  assert.equal(modificarRelay('otra versión'),null)
  assert.equal(modificarRelay(original+original),null)
})
