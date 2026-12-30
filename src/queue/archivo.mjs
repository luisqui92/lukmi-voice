import {
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync
} from 'node:fs'
import {
  dirname
} from 'node:path'

const terminados = ['Pendiente', 'Finalizada', 'Sin conexión', 'No atendió', 'Sin audio', 'Revisar', 'No llamar']
const texto = v => typeof v === 'string' && v.length <= 300

// Guarda la lista fuera del repositorio. Contiene teléfonos: solo la lee el usuario del servidor.
export function crearArchivo(ruta, log) {
  return {
    leer() {
      let crudo
      try {
        crudo = readFileSync(ruta, 'utf8')
      } catch (e) {
        if (e.code !== 'ENOENT') log('ERROR leer lista', e.code)
        return []
      }
      try {
        const items = JSON.parse(crudo)
        if (!Array.isArray(items) || items.length > 50 || !items.every(i => /^[67]\d{7}$/.test(i?.tel))) throw Error()
        return items.map(({
          tel,
          status,
          retried,
          rechazos,
          resultado,
          resumen,
          segundos,
          nombre,
          negocio,
          cita,
          campana
        }) => ({
          tel,
          // Si el programa se cortó durante esta llamada, no se vuelve a llamar solo.
          status: terminados.includes(status) ? status : 'Revisar',
          ...(retried === true && {
            retried
          }),
          ...(Number.isInteger(rechazos) && {
            rechazos
          }),
          ...(texto(nombre) && {
            nombre
          }),
          ...(texto(negocio) && {
            negocio
          }),
          ...(cita === true && {
            cita
          }),
          ...(texto(campana) && {
            campana
          }),
          ...(texto(resultado) && {
            resultado
          }),
          ...(texto(resumen) && {
            resumen
          }),
          ...(Number.isInteger(segundos) && {
            segundos
          })
        }))
      } catch {
        log('ERROR lista guardada ilegible, se empieza vacía')
        return []
      }
    },
    guardar(items) {
      try {
        mkdirSync(dirname(ruta), {
          recursive: true,
          mode: 0o700
        })
        writeFileSync(ruta + '.tmp', JSON.stringify(items), {
          mode: 0o600
        })
        renameSync(ruta + '.tmp', ruta)
      } catch (e) {
        log('ERROR guardar lista', e.code)
      }
    }
  }
}
