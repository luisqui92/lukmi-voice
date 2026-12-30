// Desde que se marca: unos segundos para conectar y el resto sonando.
const TIMBRE = 55000

export function crearCola({
  retryDelay = 5000,
  maxRechazos = 3,
  maxSeguidos = 3,
  now = Date.now
} = {}) {
  let items = [],
    run = false,
    locked = false,
    line = null,
    active = null,
    notBefore = 0,
    cancelar = null,
    seguidos = 0,
    guardar = () => {},
    registro = null,
    sinConversacion = () => {},
    log = () => {},
    desde = 0
  const rechazos = new Set()

  function pause() {
    run = false
  }

  // Recupera la lista guardada. Queda en pausa hasta que se pulse Continuar.
  function persistir(archivo) {
    items = archivo.leer()
    guardar = () => archivo.guardar(items)
    guardar()
  }

  function usar(r, avisar = () => {}, anotar = () => {}) {
    registro = r
    log = anotar
    sinConversacion = avisar
  }

  function online(v, self) {
    line = {
      v,
      self
    }
  }

  function offline(v) {
    // La lista espera la reconexión y sigue sola. step() no marca sin línea.
    if (line?.v === v) line = null
  }

  function state() {
    return {
      items,
      run,
      locked,
      online: !!line,
      busy: !!active,
      segundos: active ? Math.max(0, Math.round((now() - desde) / 1000)) : 0,
      espera: run && !active ? Math.max(0, Math.ceil((notBefore - now()) / 1000)) : 0,
      version: registro?.version(),
      fuera: registro ? !registro.abierto() : false,
      ajustes: registro?.ajustes()
    }
  }

  // Acepta una lista de números, o { lista: [{ tel, nombre, negocio }], campana }.
  function start(datos) {
    const lista = Array.isArray(datos) || !datos ? datos : datos.lista?.map(i => i?.tel)
    const nombres = new Map(Array.isArray(datos) || !datos ? [] : datos.lista?.map(i => [i?.tel, i]))
    const campana = datos?.campana
    if (campana !== undefined && !registro?.campana(campana)) throw Error('Elegí una campaña')
    if (datos && !lista) throw Error('Lista inválida')
    return iniciar(lista, nombres, campana)
  }

  function iniciar(tels, nombres, campana) {
    if (!line) throw Error('WhatsApp desconectado')
    if (locked) throw Error('Revisá la conexión')
    if (registro?.danado()) throw Error('No se pudo leer la lista de no llamar. Revisá el servidor.')
    if (run || active) throw Error('Todavía hay una llamada o lista activa')
    if (Array.isArray(tels)) {
      const i = tels.findIndex(t => '591' + t === line.self)
      if (i >= 0) throw Error('Quitá la fila ' + (i + 1) + '. Es la línea que llama.')
      if (tels.length > 50) throw Error('Máximo 50 números por lista')
    }
    if (tels) {
      if (!Array.isArray(tels) || !tels.length || tels.length > 50 || new Set(tels).size !== tels.length) throw Error()
      items = tels.map(tel => {
        if (typeof tel !== 'string' || !/^[67]\d{7}$/.test(tel) || '591' + tel === line.self) throw Error()
        const {
          nombre,
          negocio
        } = nombres.get(tel) ?? {}
        return {
          tel,
          status: 'Pendiente',
          ...(typeof nombre === 'string' && nombre.trim() && {
            nombre: nombre.trim().slice(0, 60)
          }),
          ...(typeof negocio === 'string' && negocio.trim() && {
            negocio: negocio.trim().slice(0, 60)
          }),
          ...(campana && {
            campana
          })
        }
      })
      notBefore = 0
    }
    if (!items.some(i => i.status === 'Pendiente')) throw Error()
    run = true
    guardar()
  }
  // Suma la llamada que pidió un contacto, delante de las pendientes. Si la lista está en pausa, espera.
  function sumarCita() {
    if (!registro || !run && items.some(i => i.status === 'Pendiente')) return
    const terminada = i => !['Pendiente', 'Reintentando'].includes(i.status)
    if (run && items.length >= 50 && !items.some(terminada)) return
    const c = registro.tomarCita()
    if (!c) return
    if (!run) items = []
    items = items.filter(i => i.status !== 'Pendiente' || i.tel !== c.tel || (i.campana ?? 'base') !== (c.campana ?? 'base'))
    if (items.length >= 50) items.splice(items.findIndex(terminada), 1)
    const i = items.findIndex(x => x.status === 'Pendiente')
    items.splice(i < 0 ? items.length : i, 0, {
      tel: c.tel,
      status: 'Pendiente',
      cita: true,
      ...(c.nombre && {
        nombre: c.nombre
      }),
      ...(c.negocio && {
        negocio: c.negocio
      }),
      ...(c.campana && {
        campana: c.campana
      })
    })
    run = true
    log('CITA toca llamar')
    guardar()
  }
  async function step(busy, connect, end) {
    if (busy || active || !line || locked || now() < notBefore) return
    if (registro && (registro.danado() || !registro.abierto())) return
    sumarCita()
    if (!run) return
    const item = items.find(i => i.status === 'Pendiente')
    if (!item) return pause()
    // Sin su campaña no se llama: diría el mensaje de otro cliente.
    if (registro && (registro.bloqueado(item.tel) || !registro.campana(item.campana))) {
      item.status = registro.bloqueado(item.tel) ? 'No llamar' : 'Revisar'
      if (!items.some(i => i.status === 'Pendiente')) pause()
      return guardar()
    }
    const {
      v
    } = line
    const inicio = desde = now()
    active = item;
    item.status = 'Marcando'
    guardar()
    let call, answered = false,
      done = false,
      cancelada = false,
      marcando = true,
      cortada = false,
      ring, limit

    function finish(failed = false) {
      if (done) return
      done = true;
      clearTimeout(ring);
      clearTimeout(limit)
      if (call?.callId) end(v, call.callId)
      cancelar = null
      rechazos.clear()
      if (!failed && cancelada) {
        item.rechazos = (item.rechazos ?? 0) + 1
        if (item.rechazos <= maxRechazos) {
          item.status = 'Pendiente'
          notBefore = now() + retryDelay
        } else {
          // Un número que no conecta no detiene la lista, salvo que fallen varios seguidos.
          item.status = 'Sin audio'
          if (++seguidos >= maxSeguidos) {
            seguidos = 0
            pause()
          }
        }
      } else if (!failed && item.status === 'Reintentando') {
        item.status = 'Pendiente'
        item.retried = true
        notBefore = now() + retryDelay
      } else item.status = item.status === 'Sin audio' ? 'Sin audio' : failed ? 'Revisar' : answered ? 'Finalizada' : 'No atendió'
      if (failed) {
        pause();
        locked = true
      }
      if (!items.some(i => i.status === 'Pendiente')) pause()
      if (item.status !== 'Pendiente') {
        notBefore = Math.max(notBefore, now() + (registro?.ajustes().pausa ?? 0) * 1000)
        if (!answered || item.status === 'Sin audio') sinConversacion(item, item.status)
      }
      active = null
      if (!answered) log('MARCADA', item.status, 'tras', Math.round((now() - inicio) / 1000), 's', cortada ? 'cortó LUKMI' : '')
      guardar()
    }

    function liberar() {
      locked = false
    }

    function abort(e) {
      if (done) return
      // El motivo queda en el registro, sin números de teléfono.
      if (e?.message) log('ERROR llamada', e.message.replace(/\d{6,}/g, '#').slice(0, 120))
      finish(true)
      // La línea queda bloqueada solo hasta confirmar que no hay una llamada abierta.
      if (call || !marcando) Promise.resolve().then(() => call?.hangup()).then(liberar).catch(() => {})
    }
    ring = setTimeout(() => {
      cortada = true
      if (!call) return abort()
      limit = setTimeout(abort, 6000)
      Promise.resolve().then(() => call.hangup()).catch(abort)
    }, TIMBRE)
    try {
      // Solo el número: el segundo argumento de la librería es un archivo de audio o video.
      call = await v.call('591' + item.tel).finally(() => {
        marcando = false
      })
      if (done) {
        await call.hangup();
        liberar()
        return
      }
      if (!call.callId || !call.on) throw Error()
      cancelar = id => {
        if (id !== call.callId || done || answered || cancelada) return false
        cancelada = true
        item.status = 'Reconectando'
        clearTimeout(ring)
        limit = setTimeout(abort, 6000)
        Promise.resolve().then(() => call.hangup()).catch(abort)
        return true
      }
      call.on('error', abort)
      call.on('ended', () => finish())
      call.on('connected', () => {
        if (done || answered || cancelada) return
        answered = true;
        desde = now()
        seguidos = 0
        clearTimeout(ring);
        clearTimeout(limit)
        item.status = 'En llamada';
        guardar()
        limit = setTimeout(abort, 250000)
        Promise.resolve().then(() => {
          if (!done) return connect(v, call.callId, call, item)
        }).catch(abort)
      })
      if (rechazos.has(call.callId)) cancelar(call.callId)
    } catch (e) {
      if (done && !call) liberar()
      abort(e)
    }
  }

  // El rechazo puede llegar antes de que v.call() devuelva la llamada.
  function rechazada(id) {
    if (!active || !id) return false
    if (cancelar) return cancelar(id)
    rechazos.add(id)
    return false
  }

  function noAudio(retry = false) {
    if (!active) return
    if (retry && !active.retried) {
      active.status = 'Reintentando'
      return
    }
    active.status = 'Sin audio'
    pause()
  }
  return {
    persistir,
    usar,
    guardar: () => guardar(),
    start,
    pause,
    state,
    step,
    online,
    offline,
    noAudio,
    rechazada
  }
}
