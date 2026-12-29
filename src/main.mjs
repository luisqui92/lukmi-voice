import {
  once
} from 'node:events'
import {
  queue,
  serve
} from './panel/server.mjs'
import {
  createCalls
} from './calls/controller.mjs'
import {
  startWhatsApp
} from './whatsapp/client.mjs'
import {
  runtime
} from './runtime.mjs'
import {
  activarRelayExperimental
} from './whatsapp/relay-experimental.mjs'

const log = (...a) => console.log('LUKMI', ...a)
const server = serve()
try {
  await once(server, 'listening')
  if (process.env.LUKMI_RELAY_EXPERIMENTAL === '1') activarRelayExperimental(log, queue.rechazada)
  const deps = await runtime()
  const calls = createCalls({
    ...deps,
    queue,
    log
  })
  startWhatsApp({
    ...deps,
    queue,
    calls,
    log,
    atender: process.env.LUKMI_ATENDER === '1'
  })
  setInterval(() => calls.step(), 1500)
  log('Panel privado 127.0.0.1:8176')
} catch (e) {
  server.close()
  console.error(e.code === 'EADDRINUSE' ? 'Puerto 8176 ocupado. Revisá el panel activo.' : 'Revisá LUKMI_HOME, las dependencias y la configuración privada.', e.code ?? '')
  process.exitCode = 1
}
