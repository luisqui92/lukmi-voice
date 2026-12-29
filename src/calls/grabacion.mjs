import {
  randomUUID
} from 'node:crypto'

const RITMO = 16 // muestras por milisegundo
const HUECO = 200 * RITMO // Atraso máximo de una voz respecto del reloj

// Compresión µ-law: 1 byte por muestra. La tablet la pasa después a un formato más chico.
export function comprimir(mezcla, n) {
  const salida = Buffer.allocUnsafe(n)
  for (let i = 0; i < n; i++) {
    let s = mezcla[i]
    const signo = s < 0 ? 0x80 : 0
    s = Math.min(32635, Math.abs(s)) + 132
    const e = 24 - Math.clz32(s)
    salida[i] = ~(signo | e << 4 | s >> e + 3 & 15)
  }
  return salida
}

// Las grabaciones viven solo en la memoria: nunca se escriben en el disco del servidor.
// La tablet las retira al terminar cada llamada. Si algo falla acá, la llamada sigue igual.
export function crearGrabador({
  log,
  now = () => performance.now(),
  vigencia = 2 * 3600000,
  tope = 40e6
}) {
  let hasta = 0
  const listas = new Map()

  function vencer() {
    if (now() >= hasta) listas.clear()
  }

  function empezar() {
    if (now() >= hasta) return null
    const inicio = now(),
      pistas = [0, 1].map(() => ({
        pos: 0
      }))
    let mezcla = new Int16Array(16000 * 60),
      n = 0,
      roto = false
    return {
      // 0: contacto. 1: LUKMI.
      agregar(pista, pcm) {
        if (roto) return
        try {
          const p = pistas[pista],
            reloj = Math.round((now() - inicio) * RITMO)
          // En silencio, WhatsApp manda tramas de 10 ms cada 60: sin esto la voz se adelanta y tapa a la otra.
          if (!p.pos || reloj - p.pos > HUECO) p.pos = Math.max(p.pos, reloj)
          const fin = p.pos + pcm.length
          if (fin > 16000 * 300) return
          if (fin > mezcla.length) {
            const otra = new Int16Array(Math.max(fin, mezcla.length * 2))
            otra.set(mezcla)
            mezcla = otra
          }
          for (let i = 0; i < pcm.length; i++) mezcla[p.pos + i] = Math.max(-32768, Math.min(32767, mezcla[p.pos + i] + pcm[i] * 32767))
          p.pos = fin
          n = Math.max(n, fin)
        } catch (e) {
          roto = true
          mezcla = null
          log('ERROR grabación', e.message)
        }
      },
      cerrar() {
        if (roto || !n) return null
        roto = true
        try {
          const id = randomUUID()
          listas.set(id, comprimir(mezcla, n))
          mezcla = null
          let total = 0
          for (const a of listas.values()) total += a.length
          for (const [viejo, a] of listas) {
            if (total <= tope || viejo === id) break
            listas.delete(viejo)
            total -= a.length
            log('ERROR grabación descartada: la tablet no la retiró')
          }
          return id
        } catch (e) {
          log('ERROR grabación', e.message)
          return null
        }
      }
    }
  }
  return {
    empezar,
    // La tablet lo renueva mientras el panel está abierto. Sin noticias, se deja de grabar.
    pedir(activo) {
      hasta = activo ? now() + vigencia : 0
      vencer()
    },
    listas() {
      vencer()
      return [...listas.keys()]
    },
    leer: id => listas.get(id) ?? null,
    quitar: id => listas.delete(id)
  }
}
