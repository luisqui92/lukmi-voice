import {
  createServer
} from 'node:http'
import {
  readFileSync
} from 'node:fs'
import {
  randomBytes
} from 'node:crypto'
import {
  crearCola
} from '../queue/cola.mjs'
import {
  permitido
} from './acceso.mjs'
export const queue = crearCola()
const token = randomBytes(24).toString('hex')
const page = readFileSync(new URL('./LUKMI_Llamadas.html', import.meta.url), 'utf8').replace("const token=''", "const token='" + token + "'")
let registro = null,
  grabador = null,
  muestra = null
export const usarMuestra = m => {
  muestra = m
}
export const usarGrabador = g => {
  grabador = g
}
export const usarRegistro = r => {
  registro = r
}
export function serve(port = 8176, acceso = null) {
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; media-src blob:; frame-ancestors 'none'; form-action 'none'")
    try {
      const origen = permitido(req.headers, server.address().port, acceso)
      if (!origen) throw Error()
      if (req.url === '/' && req.method === 'GET') {
        res.setHeader('Content-Type', 'text/html;charset=utf-8');
        return res.end(page)
      }
      if (req.headers['x-panel'] !== token || req.method !== 'POST' || req.headers.origin !== origen) throw Error()
      let body = ''
      for await (const part of req) {
        body += part;
        if (body.length > 32768) throw Error()
      }
      if (['/start', '/ajustes', '/no-llamar', '/campana', '/olvidar', '/quitar-cita'].includes(req.url)) {
        const data = JSON.parse(body)
        try {
          if (req.url === '/start') queue.start(data)
          else if (req.url === '/ajustes') registro.ajustar(data)
          else if (req.url === '/olvidar') registro.olvidar(data?.tel, data?.campana)
          else if (req.url === '/quitar-cita') registro.quitarCita(data?.tel, data?.campana)
          else if (req.url === '/campana') {
            if (data?.borrar) {
              if (queue.state().items.some(i => i.campana === data.borrar && !['Finalizada', 'No atendió', 'Sin conexión', 'Sin audio', 'Revisar', 'No llamar'].includes(i.status))) throw Error('Hay números pendientes con esta campaña')
              registro.borrarCampana(data.borrar)
            } else data.id = registro.guardarCampana(data)
            res.setHeader('Content-Type', 'application/json')
            return res.end(JSON.stringify({
              id: data.id,
              campanas: registro.campanas()
            }))
          } else registro.bloquear(data?.tel, data?.quitar === true)
        } catch (e) {
          res.writeHead(400, {
            'Content-Type': 'text/plain;charset=utf-8'
          });
          return res.end(e.message || 'Revisá números inválidos o repetidos')
        }
      } else if (req.url === '/muestra') {
        try {
          if (!muestra) throw Error('LUKMI todavía está arrancando')
          const audio = await muestra(JSON.parse(body) ?? {})
          res.setHeader('Content-Type', 'audio/wav')
          return res.end(audio)
        } catch (e) {
          res.writeHead(400, {
            'Content-Type': 'text/plain;charset=utf-8'
          })
          return res.end(e.message)
        }
      } else if (req.url === '/pause') queue.pause()
      else if (req.url === '/grabar') grabador?.pedir(JSON.parse(body) === true)
      else if (req.url === '/audio-guardado') grabador?.quitar(JSON.parse(body))
      else if (req.url === '/audio') {
        const audio = grabador?.leer(JSON.parse(body))
        if (!audio) throw Error()
        res.setHeader('Content-Type', 'application/octet-stream')
        return res.end(audio)
      }
      else if (req.url === '/detalle') {
        res.setHeader('Content-Type', 'application/json')
        const vistos = new Set()
        return res.end(JSON.stringify({
          campanas: registro.campanas(),
          noLlamar: registro.bloqueados(),
          citas: registro.citas(),
          // La nota va solo en la llamada más reciente de cada número y campaña.
          historial: registro.historial().map(h => {
            const k = h.campanaId + '|' + h.tel
            if (!h.campanaId || vistos.has(k)) return h
            vistos.add(k)
            return {
              ...h,
              memoria: registro.recordar(h.tel, h.campanaId)?.nota
            }
          })
        }))
      } else if (req.url !== '/state') throw Error()
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({
        ...queue.state(),
        audios: grabador?.listas() ?? []
      }))
    } catch {
      res.writeHead(400);
      res.end()
    }
  })
  return server.listen(port, '127.0.0.1')
}
