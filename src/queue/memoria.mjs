const DIA = 864e5
const VENCE = 90 * DIA
const MAX = 20000
const corto = (v, n) => typeof v === 'string' ? v.replace(/[\s"«»<>]+/g, ' ').trim().slice(0, n) : ''

// Una sola nota por número y por campaña. Lo hablado en una campaña nunca se usa en otra.
export function crearMemoria({
  leer,
  escribir,
  log,
  ahora = Date.now
}) {
  let notas = new Map(),
    danada = false
  const clave = (tel, campana) => (campana ?? 'base') + '|' + tel
  danada = !leer('memoria.json', l => {
    if (!Array.isArray(l) || !l.every(x => Array.isArray(x) && typeof x[0] === 'string' && x[1] && typeof x[1] === 'object')) throw Error()
    notas = new Map(l)
  })

  function guardar() {
    // Con el archivo ilegible se sigue llamando sin memoria, sin pisar lo que había.
    if (danada) return log('ERROR memoria ilegible, no se guarda')
    try {
      escribir('memoria.json', [...notas])
    } catch (e) {
      log('ERROR guardar memoria', e.code)
    }
  }
  return {
    // Nombre y negocio se conservan. Lo conversado vence a los 90 días.
    recordar(tel, campana) {
      const m = notas.get(clave(tel, campana))
      if (!m) return null
      const dias = Math.max(0, Math.floor((ahora() - m.fecha) / DIA))
      return {
        nombre: m.nombre,
        negocio: m.negocio,
        ...(m.nota && ahora() - m.fecha < VENCE && {
          nota: m.nota,
          resultado: m.resultado,
          dias
        })
      }
    },
    anotar(tel, campana, dato) {
      const k = clave(tel, campana),
        antes = notas.get(k) ?? {},
        nota = corto(dato.nota, 400)
      const m = {
        nombre: corto(dato.nombre, 60) || antes.nombre || '',
        negocio: corto(dato.negocio, 60) || antes.negocio || '',
        nota: nota || antes.nota || '',
        resultado: nota ? dato.resultado : antes.resultado,
        fecha: nota ? ahora() : antes.fecha ?? ahora()
      }
      notas.delete(k)
      notas.set(k, m)
      while (notas.size > MAX) notas.delete(notas.keys().next().value)
      guardar()
    },
    olvidar(tel, campana) {
      if (notas.delete(clave(tel, campana))) guardar()
    }
  }
}
