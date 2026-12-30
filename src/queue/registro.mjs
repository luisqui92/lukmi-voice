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

import {
  randomUUID
} from 'node:crypto'
import {
  crearAgenda
} from './agenda.mjs'
import {
  crearMemoria
} from './memoria.mjs'
import {
  BASE,
  VOCES
} from '../gemini/prompt.mjs'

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
      pausa: 20,
      voz: VOCES[0]
    },
    bloqueados = new Set(),
    danado = false,
    campanas = [BASE],
    campanasMal = false,
    version = 1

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
    if (a.voz !== undefined && !VOCES.includes(a.voz)) throw Error('Elige una voz de la lista')
    return {
      desde: a.desde,
      hasta: a.hasta,
      pausa: a.pausa,
      voz: a.voz ?? ajustes.voz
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

  function limpiar(c, id) {
    const t = (v, max, falta) => {
      const s = typeof v === 'string' ? v.trim() : ''
      if (!s && falta) throw Error(falta)
      if (s.length > max) throw Error(`Texto demasiado largo: máximo ${max} caracteres`)
      return s
    }
    return {
      id,
      nombre: t(c?.nombre, 60, 'Escribí el nombre de la campaña'),
      empresa: t(c?.empresa, 60, 'Escribí el nombre de la empresa'),
      saludo: t(c?.saludo, 300, 'Escribí el saludo').replace(/\s+/g, ' '),
      objetivo: t(c?.objetivo, 500),
      info: t(c?.info, 6000, id !== BASE.id && 'Escribí la información que puede dar LUKMI'),
      oferta: t(c?.oferta, 800),
      objeciones: t(c?.objeciones, 2000)
    }
  }
  campanasMal = !leer('campanas.json', l => {
    if (!Array.isArray(l) || !l.every(c => typeof c?.id === 'string')) throw Error()
    const lista = l.map(c => limpiar(c, c.id))
    // Al guardar otra campaña se copió también el saludo original, con acento argentino.
    for (const c of lista)
      if (c.id === BASE.id && c.saludo === BASE.saludo.replace('Tienes', 'Tenés')) c.saludo = BASE.saludo
    campanas = lista.some(c => c.id === BASE.id) ? lista : [BASE, ...lista]
  })

  const memoria = crearMemoria({
    leer,
    escribir,
    log,
    ahora
  })

  const agenda = crearAgenda({
    leer,
    escribir,
    log,
    ahora
  })

  function escribirCampanas(lista) {
    if (campanasMal) throw Error('No se pudieron leer las campañas. Revisá el servidor.')
    escribir('campanas.json', lista)
    campanas = lista
  }

  function bloquear(tel, quitar = false) {
    if (typeof tel !== 'string' || !TEL.test(tel)) throw Error('Número inválido')
    if (danado) throw Error('No se pudo leer la lista de no llamar')
    if (quitar) bloqueados.delete(tel)
    else bloqueados.add(tel)
    version++
    escribir('no-llamar.json', [...bloqueados])
  }
  return {
    version: () => version,
    recordar: memoria.recordar,
    memorizar: memoria.anotar,
    ahora,
    citas: agenda.citas,
    agendar(cita) {
      agenda.agendar(cita)
      version++
    },
    quitarCita(tel, campana) {
      if (typeof tel !== 'string' || !TEL.test(tel)) throw Error('Número inválido')
      agenda.quitar(tel, campana)
      version++
    },
    tomarCita() {
      const c = agenda.tomar()
      if (c) version++
      return c
    },
    olvidar(tel, campana) {
      if (typeof tel !== 'string' || !TEL.test(tel)) throw Error('Número inválido')
      memoria.olvidar(tel, campana)
      version++
    },
    campanas: () => campanas,
    campana: id => campanas.find(c => c.id === (id ?? BASE.id)) ?? null,
    guardarCampana(c) {
      const vieja = c?.id && campanas.find(x => x.id === c.id)
      if (c?.id && !vieja) throw Error('Esa campaña ya no existe')
      if (!vieja && campanas.length >= 30) throw Error('Máximo 30 campañas')
      const nueva = limpiar(c, vieja ? vieja.id : randomUUID())
      escribirCampanas(vieja ? campanas.map(x => x === vieja ? nueva : x) : [...campanas, nueva])
      return nueva.id
    },
    borrarCampana(id) {
      if (id === BASE.id) throw Error('La campaña principal no se puede borrar')
      escribirCampanas(campanas.filter(c => c.id !== id))
    },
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
      version++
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
