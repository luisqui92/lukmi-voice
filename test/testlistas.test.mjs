import {
  queue as q,
  serve
} from '../src/panel/server.mjs'
import {
  EventEmitter
} from 'node:events'
import assert from 'node:assert/strict'
import vm from 'node:vm'
let calls = [],
  last
q.online({
  async call(n) {
    calls.push(n);
    return last = Object.assign(new EventEmitter(), {
      callId: n
    })
  }
}, '59170000000')
const step = () => q.step(false, () => {}, () => {})
import {
  once
} from 'node:events'
const server = serve(0)
await once(server, 'listening')
try {
  const url = 'http://127.0.0.1:' + server.address().port
  const page = await (await fetch(url)).text()
  const els = {},
    alerts = []

  function el() {
    return {
      value: '',
      children: [{}, {
        append() {}
      }],
      querySelector: el,
      setAttribute() {},
      append() {},
      replaceChildren() {},
      focus() {},
      lastChild: {
        setAttribute() {}
      },
      firstChild: {}
    }
  }
  const document = {
    getElementById: id => els[id] ??= el(),
    createElement: el,
    querySelector: el,
    querySelectorAll: () => []
  }
  q.start(['70000001']);
  await step();
  last.emit('connected');
  last.emit('ended')
  const ctx = vm.createContext({
    document,
    confirm: () => true,
    alert: m => alerts.push(m),
    fetch: (p, o) => fetch(url + p, {
      ...o,
      headers: {
        ...o.headers,
        origin: url
      }
    }),
    setInterval() {}
  })
  const run = s => vm.runInContext(s, ctx)
  run(page.split('<script>')[1].split('</script>')[0])
  while (run('polling')) await new Promise(r => setTimeout(r, 5))
  els.new.onclick()
  els.nums.value = '70000002\n70000000\n70000003'
  els.f.onsubmit({
    preventDefault() {}
  })
  await els.dial.onclick();
  await run("api('state')")
  assert.equal(run('contacts.length'), 3);
  assert.match(alerts[0], /fila 2/);
  assert.equal(calls.length, 1)
  run('contacts.splice(1,1);render()')
  await els.dial.onclick()
  for (let i = 0; i < 2; i++) {
    await step();
    last.emit('connected');
    last.emit('ended')
  }
  assert.deepEqual(calls, ['59170000001', '59170000002', '59170000003'])
  console.log('OK', alerts)
} finally {
  server.close()
}
