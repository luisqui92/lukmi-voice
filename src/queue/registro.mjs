import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync
} from 'node:fs'
import {
  join
} from 'node:path'

const TEL = /^[67]\d{7}$/
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/
const minutos = h => Number(h.slice(0, 2)) * 60 + Number(h.slice(3))

// Resultados, números que no se deben llamar y horario. Son datos privados: quedan fuera del repositorio.
export function crearRegistro(carpeta, log, ahora = Date.now) {
  const ruta = n => join(carpeta, n)
  mkdirSync(carpeta, {
    recursive: true,
    mode: 0o700
  })
  let ajustes = {
      desde: '08:00',
      hasta: '20:00',
      pausa: 20
    },
    bloqueados = new Set(),
    danado = false

  function leer(nombre, usar) {
    try {
      usar(JSON.parse(readFileSync(ruta(nombre), 'utf8')))
    } catch (e) {
      if (e.code === 'ENOENT') return true
      log('ERROR leer', nombre)
      return false
    }
    return true
  }

  function escribir(nombre, datos) {
    writeFileSync(ruta(nombre + '.tmp'), JSON.stringify(datos), {
      mode: 0o600
    })
    renameSync(ruta(nombre + '.tmp'), ruta(nombre))
  }

  function validar(a) {
    if (!HORA.test(a?.desde) || !HORA.test(a?.hasta) || minutos(a.desde) >= minutos(a.hasta)) throw Error('Revisá el horario')
    if (!Number.isInteger(a.pausa) || a.pausa < 0 || a.pausa > 3600) throw Error('La pausa va de 0 a 3600 segundos')
    return {
      desde: a.desde,
      hasta: a.hasta,
      pausa: a.pausa
    }
  }
  leer('ajustes.json', a => {
    ajustes = validar(a)
  })
  // Sin poder leer a quién no llamar, no se llama a nadie.
  danado = !leer('no-llamar.json', l => {
    if (!Array.isArray(l) || !l.every(t => TEL.test(t))) throw Error()
    bloqueados = new Set(l)
  })

  function bloquear(tel, quitar = false) {
    if (typeof tel !== 'string' || !TEL.test(tel)) throw Error('Número inválido')
    if (danado) throw Error('No se pudo leer la lista de no llamar')
    if (quitar) bloqueados.delete(tel)
    else bloqueados.add(tel)
    escribir('no-llamar.json', [...bloqueados])
  }
  return {
    ajustes: () => ajustes,
    ajustar(a) {
      const nuevo = validar(a)
      escribir('ajustes.json', nuevo)
      ajustes = nuevo
    },
    danado: () => danado,
    bloqueado: tel => bloqueados.has(tel),
    bloqueados: () => [...bloqueados],
    bloquear,
    // Bolivia: UTC-4 todo el año.
    abierto() {
      const m = (Math.floor(ahora() / 60000) - 240) % 1440
      return m >= minutos(ajustes.desde) && m < minutos(ajustes.hasta)
    },
    // Una línea por anotación. La última con el mismo id reemplaza a las anteriores.
    anotar(r) {
      try {
        appendFileSync(ruta('historial.jsonl'), JSON.stringify(r) + '\n', {
          mode: 0o600
        })
      } catch (e) {
        log('ERROR guardar resultado', e.code)
      }
    },
    historial() {
      let texto = ''
      try {
        texto = readFileSync(ruta('historial.jsonl'), 'utf8')
      } catch {}
      const todo = new Map()
      for (const l of texto.split('\n')) {
        try {
          const r = JSON.parse(l)
          if (r?.id) todo.set(r.id, r)
        } catch {}
      }
      return [...todo.values()].slice(-2000).reverse()
    }
  }
}
