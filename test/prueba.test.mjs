import {
  EventEmitter
} from 'node:events'
import assert from 'node:assert/strict'
import {
  queue as q,
  serve
} from '../src/panel/server.mjs'
let calls = [],
  audio = 0
const v = {
  async call(n) {
    calls.push(n);
    return Object.assign(new EventEmitter(), {
      callId: n
    })
  }
}
let last
const original = v.call
v.call = async n => last = await original(n)
const step = () => q.step(false, () => audio++, () => {})
q.online(v, '59170000000')
for (const a of [
    ['70000000'],
    ['x'],
    ['70000001', '70000001'],
    []
  ]) assert.throws(() => q.start(a))
q.start(['70000001', '70000002'])
await q.step(true);
assert.equal(calls.length, 0)
await step();
await step();
assert.equal(calls.length, 1);
assert.equal(audio, 0)
last.emit('connected');
last.emit('connected');
await step();
assert.equal(audio, 1)
q.pause();
assert.equal(q.state().busy, true);
last.emit('ended');
await step();
assert.equal(calls.length, 1)
q.start(null);
await step();
last.emit('ended');
await step();
assert.equal(calls.length, 2);
assert.equal(q.state().run, false)
import {
  once
} from 'node:events'
const server = serve(0)
await once(server, 'listening')
try {
  const url = 'http://127.0.0.1:' + server.address().port
  const page = await (await fetch(url)).text()
  const token = page.match(/const token='([a-f0-9]+)'/)[1]
  assert.equal((await fetch(url + '/start', {
    method: 'POST'
  })).status, 400)
  assert.equal((await fetch(url + '/state', {
    method: 'POST',
    headers: {
      origin: url,
      'x-panel': token
    }
  })).status, 200)
  console.log('OK · pruebas locales sin WhatsApp')
} finally {
  server.close()
}
