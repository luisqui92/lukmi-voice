import {
  readFileSync
} from 'node:fs'

// Dirección de Tailscale y dueño, escritos por scripts/abrir-panel.sh. Sin este archivo solo se entra por el túnel.
export function leerAcceso(archivo, log) {
  try {
    const {
      host,
      usuario
    } = JSON.parse(readFileSync(archivo, 'utf8'))
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net$/.test(host) || typeof usuario !== 'string' || !usuario) throw Error()
    return {
      host,
      usuario
    }
  } catch (e) {
    if (e.code !== 'ENOENT') log('ERROR panel.json: solo se entra por el túnel')
    return null
  }
}

// Devuelve el origen permitido para este pedido, o nada si no puede entrar.
// Tailscale escribe quién entra y borra lo que traiga el navegador. Desde internet no llega ningún usuario.
export function permitido({
  host,
  'tailscale-user-login': usuario
}, puerto, acceso) {
  if (host === '127.0.0.1:' + puerto) return 'http://' + host
  if (acceso && host === acceso.host && usuario === acceso.usuario) return 'https://' + host
}
