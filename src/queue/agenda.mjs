const MIN = 60000
const TARDE = 24 * 60 * MIN

// Fecha y hora de Bolivia (UTC-4 todo el año), como «2026-12-30 15:30».
export const enBolivia = t => new Date(t - 240 * MIN).toISOString().slice(0, 16).replace('T', ' ')

// Pasa lo que entendió el modelo a un momento concreto. Si no es claro, no se agenda nada.
export function momento({
  minutos,
  fecha
}, desde) {
  let t = NaN
  if (Number.isInteger(minutos) && minutos > 0) t = desde + minutos * MIN
  else if (/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(fecha ?? '')) t = Date.parse(fecha.replace(' ', 'T') + ':00-04:00')
  return t >= desde + MIN && t <= desde + 30 * 24 * 60 * MIN ? t : null
}

// Llamadas que pidió el propio contacto. Una sola por número y campaña.
export function crearAgenda({
  leer,
  escribir,
  log,
  ahora = Date.now
}) {
  let citas = []
  const danada = !leer('agenda.json', l => {
    if (!Array.isArray(l) || !l.every(c => /^[67]\d{7}$/.test(c?.tel) && Number.isFinite(c.hora))) throw Error()
    citas = l
  })
  const otra = (tel, campana) => c => c.tel !== tel || campana !== undefined && (c.campana ?? 'base') !== campana

  function guardar(nuevas) {
    // Sin poder anotar que ya se llamó, se podría llamar dos veces: mejor no llamar.
    if (danada) throw Error('No se pudo leer la agenda. Revisa el servidor.')
    escribir('agenda.json', nuevas)
    citas = nuevas
  }
  return {
    agendar(cita) {
      guardar([...citas.filter(otra(cita.tel, cita.campana ?? 'base')), cita].sort((a, b) => a.hora - b.hora).slice(0, 500))
    },
    // Sin campaña, quita todas las de ese número.
    quitar(tel, campana) {
      const quedan = citas.filter(otra(tel, campana))
      if (quedan.length !== citas.length) guardar(quedan)
    },
    // Retira la que ya toca. Con más de un día de atraso deja de tener sentido llamar.
    tomar() {
      const t = ahora(),
        toca = citas.find(c => c.hora <= t)
      if (!toca) return null
      try {
        guardar(citas.filter(c => c !== toca && c.hora > t - TARDE))
      } catch (e) {
        log('ERROR agenda', e.code ?? '')
        return null
      }
      return t - toca.hora > TARDE ? null : toca
    },
    citas: () => citas
  }
}
