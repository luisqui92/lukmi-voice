import {
  registerHooks
} from 'node:module'
import {
  readFileSync
} from 'node:fs'

const target = '/voip/relay/WaManualRelay.js'
const cambios = [
  // Ante un 452 con direcciones iguales, la librería descarta la ruta sin probar los demás formatos.
  ['if (echoedSame || conn.allocateStage >= candidates.length - 1) {', 'if (conn.allocateStage >= candidates.length - 1) {'],
  // Un formato alternativo puede fallar con otro código. También hay que seguir con el siguiente.
  ['type === 0x0113 && errorInfo?.errorCode === 452', 'type === 0x0113 && (errorInfo?.errorCode === 452 || conn.allocateStage > 0)'],
  // Muestra en el registro normal qué formato aceptó el relay.
  ["this.logger.info('[RELAY] allocate accepted'", "this.logger.warn('[RELAY] allocate accepted'"]
]

// Devuelve null si la versión instalada no coincide con la esperada.
export function modificarRelay(src) {
  for (const [antes, despues] of cambios) {
    if (src.split(antes).length !== 2) return null
    src = src.replace(antes, () => despues)
  }
  return src
}

export function activarRelayExperimental(log) {
  registerHooks({
    load(url, ctx, next) {
      if (!url.endsWith(target)) return next(url, ctx)
      const source = modificarRelay(readFileSync(new URL(url), 'utf8'))
      if (!source) {
        log('RELAY experimental NO aplicado, versión distinta')
        return next(url, ctx)
      }
      log('RELAY experimental activo')
      return {
        format: 'module',
        source,
        shortCircuit: true
      }
    }
  })
}
