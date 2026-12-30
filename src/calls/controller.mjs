import {
  CORTADA,
  SIN_AUDIO,
  reset,
  createStream
} from '../audio/stream.mjs'
import {
  createLive
} from '../gemini/live.mjs'
export function createCalls({
  queue,
  ai,
  context,
  haciaGemini,
  haciaWhatsApp,
  log,
  now = () => performance.now(),
  acceptDelay = 500,
  terminada = () => {},
  campana = () => null,
  contacto = () => null,
  voz = () => null,
  grabar = () => null
}) {
  const getCurrent = () => current
  const {
    connect,
    send
  } = createLive({
    ai,
    context,
    getCurrent,
    now,
    finish,
    log,
    haciaWhatsApp
  })
  const {
    tick,
    inbound
  } = createStream({
    getCurrent,
    now,
    send,
    finish,
    log,
    haciaGemini
  })
  const seen = new Set();
  let current = null;

  function finish(c, reason, hang = true) {
    if (current !== c) return;
    // Solo se reintenta si cortó LUKMI. Si colgó el contacto, no se lo vuelve a llamar.
    if (c.outgoing && !c.firstRx && now() - c.start >= 5000) queue.noAudio(reason === SIN_AUDIO);
    else if (c.outgoing && !['despedida', CORTADA, '4 minutos', 'WhatsApp', 'cierre'].includes(reason)) queue.pause();
    if (c.tap) c.manager.off('call_inbound_audio', c.tap);
    log('RX', JSON.stringify(c.stats));
    if (c.direct) c.call?.off?.('inbound_audio', c.direct);
    current = null;
    clearInterval(c.clock);
    clearTimeout(c.limit);
    clearTimeout(c.bye);
    clearTimeout(c.retry);
    clearTimeout(c.watch);
    c.gen++;
    try {
      c.live?.close()
    } catch {}
    reset(c);
    log('FIN', reason, Math.round((now() - c.start) / 1000), 's');
    if (c.item && reason !== SIN_AUDIO) terminada(c.item, c.dialogo, Math.round((now() - c.start) / 1000), c.grabacion?.cerrar());
    if (hang) Promise.resolve().then(() => c.v.hangup(c.id)).catch(() => log('ERROR colgar'));
  }
  async function incoming(v, id, outgoing = false, call = null, item = null) {
    if (outgoing && (current || !id || seen.has(id))) throw Error('línea ocupada');
    if (!id || current || seen.has(id)) return;
    seen.add(id);
    setTimeout(() => seen.delete(id), 600000).unref();
    const c = current = {
      v,
      id,
      outgoing,
      item,
      campana: item ? campana(item.campana) : null,
      contacto: item ? contacto(item) : null,
      voz: voz(),
      dialogo: [],
      pre: [],
      gen: 0,
      retries: 0,
      start: now(),
      last: 0,
      rx: 0,
      out: 0,
      tx: 0,
      peak: 0,
      lag: 0
    };
    reset(c);
    c.stats = {
      global: 0,
      directa: 0,
      motor: 0,
      idDistinto: 0,
      formato: 0,
      validos: 0
    };
    c.call = call
    const manager = v.coordinator?.manager;
    if (outgoing && typeof manager?.on === 'function' && typeof manager.off === 'function') {
      c.manager = manager;
      c.tap = (arg, pcm) => {
        if (current !== c) return;
        const key = typeof arg === 'string' ? arg : arg?.callId ?? arg?.id;
        if (key !== id) {
          c.stats.motor++;
          c.stats.idDistinto++;
          return
        }
        inbound(v, id, pcm ?? arg?.pcm, 'motor');
      };
      manager.on('call_inbound_audio', c.tap);
      log('Monitor motor activo');
    } else if (outgoing) log('Monitor motor no disponible');
    if (call) {
      c.direct = (arg, pcm) => {
        if (current === c) inbound(v, id, arg?.pcm ?? (ArrayBuffer.isView(arg) ? arg : pcm), 'directa')
      }
      call.on('inbound_audio', c.direct)
    }
    try {
      c.limit = setTimeout(() => finish(c, 'espera al aceptar'), 15000);
      await new Promise(r => setTimeout(r, acceptDelay));
      if (current !== c) return;
      if (!outgoing) await v.acceptCall(id);
      if (current !== c) return;
      clearTimeout(c.limit);
      c.start = c.report = c.prev = now();
      c.limit = setTimeout(() => finish(c, '4 minutos'), 240000);
      c.bye = setTimeout(() => {
        c.closing = true;
        send(c, {
          text: 'Cierre de la llamada. Despídete una sola vez en una frase corta.'
        });
      }, 230000);
      log('ACEPTADA', outgoing ? 'saliente' : 'entrante');
      if (item) c.grabacion = grabar();
      v.coordinator.setExternalAudioMode(id, true);
      c.clock = setInterval(() => tick(c), 60);
      await connect(c);
    } catch {
      finish(c, 'error al aceptar o activar audio')
    }
  }

  function ended(v, id) {
    if (current?.v === v && current.id === id) finish(current, 'WhatsApp', false)
  }

  function disconnected(v) {
    if (current && current.v === v) current.offline = now()
  }

  // Al apagar, corta la llamada en curso para que el contacto no quede en silencio.
  function cerrar() {
    if (!current) return false
    finish(current, 'cierre')
    return true
  }

  function step() {
    return queue.step(!!current, (v, id, call, item) => incoming(v, id, true, call, item), ended)
  }
  return {
    incoming,
    inbound,
    ended,
    disconnected,
    step,
    cerrar,
    busy: () => !!current
  }
}
