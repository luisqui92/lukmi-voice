export function crearCola() {
  let items = [],
    run = false,
    locked = false,
    line = null,
    active = null

  function pause() {
    run = false
  }

  function online(v, self) {
    line = {
      v,
      self
    }
  }

  function offline(v) {
    if (line?.v === v) {
      line = null;
      pause()
    }
  }

  function state() {
    return {
      items,
      run,
      locked,
      online: !!line,
      busy: !!active
    }
  }

  function start(tels) {
    if (!line) throw Error('WhatsApp desconectado')
    if (locked) throw Error('Revisá la conexión')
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
        return {
          tel,
          status: 'Pendiente'
        }
      })
    }
    if (!items.some(i => i.status === 'Pendiente')) throw Error()
    run = true
  }
  async function step(busy, connect, end) {
    if (!run || busy || active || !line || locked) return
    const item = items.find(i => i.status === 'Pendiente')
    if (!item) return pause()
    const {
      v
    } = line
    active = item;
    item.status = 'Marcando'
    let call, answered = false,
      done = false,
      ring, limit

    function finish(failed = false) {
      if (done) return
      done = true;
      clearTimeout(ring);
      clearTimeout(limit)
      if (call?.callId) end(v, call.callId)
      item.status = item.status === 'Sin audio' ? 'Sin audio' : failed ? 'Revisar' : answered ? 'Finalizada' : 'Sin conexión'
      if (failed) {
        pause();
        locked = true
      }
      if (!items.some(i => i.status === 'Pendiente')) pause()
      active = null
    }

    function abort() {
      if (done) return
      finish(true)
      Promise.resolve().then(() => call?.hangup()).catch(() => {})
    }
    ring = setTimeout(() => {
      if (!call) return abort()
      limit = setTimeout(abort, 6000)
      Promise.resolve().then(() => call.hangup()).catch(abort)
    }, 35000)
    try {
      call = await v.call('591' + item.tel)
      if (done) {
        await call.hangup();
        return
      }
      if (!call.callId || !call.on) throw Error()
      call.on('error', abort)
      call.on('ended', () => finish())
      call.on('connected', () => {
        if (done || answered) return
        answered = true;
        clearTimeout(ring);
        clearTimeout(limit)
        item.status = 'En llamada';
        limit = setTimeout(abort, 250000)
        Promise.resolve().then(() => {
          if (!done) return connect(v, call.callId, call)
        }).catch(abort)
      })
    } catch {
      abort()
    }
  }

  function noAudio() {
    if (active) {
      active.status = 'Sin audio';
      pause()
    }
  }
  return {
    start,
    pause,
    state,
    step,
    online,
    offline,
    noAudio
  }
}
