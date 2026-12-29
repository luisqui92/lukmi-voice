export const SIN_AUDIO = 'SIN AUDIO ENTRANTE'
export const CORTADA = 'contacto cortó'
const ESPERA_AUDIO = 8000
const ESPERA_SALUDO = 3000

export function reset(c) {
  c.q = [];
  c.pos = 0;
  c.n = 0;
  c.ready = false
}

export function createStream({
  getCurrent,
  now,
  send,
  finish,
  log,
  haciaGemini
}) {
  // Un «hola» al atender cancelaría el saludo: Gemini escucha recién cuando empieza a saludar.
  const saludando = c => c.saludo && now() - c.saludo < ESPERA_SALUDO

  function tick(c) {
    if (getCurrent() !== c) return;
    const t = now();
    if (c.outgoing && !c.firstRx && t - c.start >= ESPERA_AUDIO) return finish(c, SIN_AUDIO);
    // En silencio siguen llegando paquetes. Si paran, el contacto colgó aunque no llegue el aviso.
    if (c.firstRx && !c.offline && t - c.last >= 10000) return finish(c, CORTADA);
    if (c.salida && !c.n && (c.finalizado || t - c.salida > 5000)) {
      c.drenado ??= t;
      if (t - c.drenado >= 800) return finish(c, 'despedida');
      return;
    }
    delete c.drenado;
    c.lag = Math.max(c.lag, t - c.prev - 60);
    c.prev = t;
    if (t - c.report >= 2000) {
      log('t', Math.round((t - c.start) / 1000), 's entrada_ms', Math.round(c.rx / 16), 'pico', c.peak.toFixed(3), 'gemini_ms', Math.round(c.out / 16), 'enviado_ms', Math.round(c.tx / 16), 'cola_ms', Math.round(c.n / 16), 'atraso_ms', Math.round(c.lag));
      c.report = t;
      c.rx = c.out = c.tx = c.peak = c.lag = 0;
    }
    if (c.live && c.last && t - c.last > 1050 && !c.paused) {
      c.paused = true;
      log('PAUSA sin paquetes');
      send(c, {
        audioStreamEnd: true
      });
    }
    if (c.offline && t - Math.max(c.offline, c.last) > 8000) return finish(c, 'WhatsApp sin audio');
    if (c.live && !saludando(c) && c.voice && t - c.voice < 900 && t - c.last > 150 && t - c.filled >= 60) {
      const ms = Math.min(180, Math.floor((t - c.filled) / 60) * 60);
      c.filled += ms;
      send(c, {
        audio: {
          data: Buffer.alloc(ms * 32).toString('base64'),
          mimeType: 'audio/pcm;rate=16000'
        }
      });
    }
    // Sin audio entrante no se empieza el saludo: la llamada puede cortarse y repetirse.
    if (c.outgoing && !c.firstRx) return;
    if (!c.started && t - c.start < 5000 && (!c.firstRx || t - c.firstRx < 240)) return;
    if (!c.n || (!c.ready && c.n < 960 && t - c.first < 120)) return;
    if (!c.started) {
      c.started = true;
      log('INICIO AUDIO ms', Math.round(t - c.start))
    }
    if (c.voice) {
      log('DESDE PICO ms', Math.round(t - c.voice));
      c.voice = 0
    }
    const block = new Float32Array(960);
    let i = 0;
    while (c.n && i < 960) {
      const q = c.q[0],
        k = Math.min(960 - i, q.length - c.pos);
      block.set(q.subarray(c.pos, c.pos + k), i);
      c.pos += k;
      i += k;
      c.n -= k;
      if (c.pos === q.length) {
        c.q.shift();
        c.pos = 0
      }
    }
    if (!c.n) c.ready = false;
    try {
      const result = c.v.coordinator.feedLiveAudio(c.id, block);
      c.grabacion?.agregar(1, block);
      result?.catch?.(() => finish(c, 'error de salida'));
      c.tx += i;
    } catch {
      finish(c, 'error de salida')
    }
  }

  function inbound(v, arg, audio, source = 'global') {
    const c = getCurrent();
    if (!c || c.v !== v) return;
    c.stats[source]++;
    const id = typeof arg === 'string' ? arg : arg?.callId ?? arg?.call?.callId;
    if (id && id !== c.id) {
      c.stats.idDistinto++;
      return
    }
    const pcm = audio?.pcm ?? audio ?? arg?.pcm ?? arg;
    if (!pcm?.length || typeof pcm.some !== 'function') {
      if (!c.stats.formato++) log('Formato RX', source, typeof pcm, pcm?.constructor?.name);
      return;
    }
    if (c.source && c.source !== source && now() - c.last < 1500) return;
    if (c.source !== source) {
      c.source = source;
      log('ENTRADA', source)
    }

    if (c.paused) log('ENTRADA recuperada');
    c.stats.validos++;
    c.grabacion?.agregar(0, pcm);
    c.last = now();
    c.firstRx ??= c.last;
    c.filled = c.last;
    if (pcm.some(x => Math.abs(x) > 0.035)) c.voice = c.last;
    c.paused = false;
    c.rx += pcm.length;
    for (const x of pcm) c.peak = Math.max(c.peak, Math.abs(x));
    const a = {
      data: haciaGemini(pcm),
      mimeType: 'audio/pcm;rate=16000'
    };
    if (saludando(c)) return;
    if (c.live) send(c, {
      audio: a
    });
    else {
      c.pre.push(a);
      if (c.pre.length > 30) c.pre.shift()
    }
  }
  return {
    tick,
    inbound
  }
}
