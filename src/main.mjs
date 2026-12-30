import {
  once
} from 'node:events'
import {
  homedir
} from 'node:os'
import {
  resolve
} from 'node:path'
import {
  crearArchivo
} from './queue/archivo.mjs'
import {
  crearRegistro
} from './queue/registro.mjs'
import {
  crearGrabador
} from './calls/grabacion.mjs'
import {
  crearResultados
} from './calls/resultado.mjs'
import {
  crearMuestra
} from './gemini/muestra.mjs'
import {
  leerAcceso
} from './panel/acceso.mjs'
import {
  queue,
  serve,
  usarMuestra,
  usarGrabador,
  usarRegistro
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
const datos = resolve(process.env.LUKMI_DATOS || homedir() + '/.lukmi-voice')
const server = serve(8176, leerAcceso(datos + '/panel.json', log))
try {
  await once(server, 'listening')
  if (process.env.LUKMI_RELAY_EXPERIMENTAL === '1') activarRelayExperimental(log, queue.rechazada)
  queue.persistir(crearArchivo(resolve(process.env.LUKMI_LISTA || homedir() + '/.lukmi-voice/lista.json'), log))
  const registro = crearRegistro(datos, log)
  usarRegistro(registro)
  const grabador = crearGrabador({
    log
  })
  usarGrabador(grabador)
  const deps = await runtime()
  const resultados = crearResultados({
    ai: deps.ai,
    registro,
    queue,
    log
  })
  queue.usar(registro, resultados.sinConversacion, log)
  const calls = createCalls({
    ...deps,
    queue,
    log,
    terminada: resultados.terminada,
    campana: registro.campana,
    contacto: resultados.contacto,
    voz: () => registro.ajustes().voz,
    grabar: grabador.empezar
  })
  usarMuestra(crearMuestra({
    ...deps,
    ocupada: () => calls.busy() || queue.state().busy
  }))
  startWhatsApp({
    ...deps,
    queue,
    calls,
    log,
    atender: process.env.LUKMI_ATENDER === '1'
  })
  const reloj = setInterval(() => calls.step(), 1500)
  for (const s of ['SIGTERM', 'SIGINT']) process.once(s, () => {
    clearInterval(reloj)
    queue.pause()
    log('APAGANDO')
    setTimeout(() => process.exit(0), calls.cerrar() ? 2000 : 0)
  })
  log('Panel privado 127.0.0.1:8176')
} catch (e) {
  server.close()
  console.error(e.code === 'EADDRINUSE' ? 'Puerto 8176 ocupado. Revisá el panel activo.' : 'Revisá LUKMI_HOME, las dependencias y la configuración privada.', e.code ?? '')
  process.exitCode = 1
}
