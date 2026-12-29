const logger = {
  level: 'silent',
  child() {
    return this
  },
  trace() {},
  debug() {},
  info() {},
  warn() {},
  error() {},
  fatal() {}
};

// Sesión cerrada, bloqueada, dañada o abierta en otro programa: insistir no sirve.
const sinRetorno = [401, 403, 405, 411, 440, 500]

const esColgar = node => node?.tag === 'call' && node.content?.[0]?.tag === 'terminate'

// Si la conexión se cayó durante la llamada, el aviso de colgar sale por la conexión nueva.
export function crearColgado(log) {
  let abierto = null,
    pendientes = []
  async function enviar(node) {
    await abierto.enviar(node)
    log('COLGADO enviado por la conexión nueva')
  }
  return {
    envolver(sock) {
      const original = sock.sendNode.bind(sock)
      const conexion = {
        enviar: original
      }
      sock.sendNode = async node => {
        try {
          return await original(node)
        } catch (e) {
          if (!esColgar(node)) throw e
          if (abierto && abierto !== conexion) return enviar(node)
          pendientes.push(node)
        }
      }
      return {
        async abrir() {
          abierto = conexion
          const lista = pendientes
          pendientes = []
          for (const node of lista) await enviar(node).catch(() => log('ERROR colgar'))
        },
        cerrar() {
          if (abierto === conexion) abierto = null
        }
      }
    }
  }
}

// Últimos avisos antes de una caída. Solo tipos y tiempos: sin números, claves ni contenido.
export function crearRastro(now = Date.now) {
  const lista = []
  let datos = 0,
    leidos = 0

  function anotar(sentido, n) {
    const a = n?.attrs ?? {},
      dentro = Array.isArray(n?.content) ? n.content[0]?.tag : ''
    lista.push([now(), sentido + [n?.tag, a.class, a.type, dentro, a.error && 'error' + a.error].filter(Boolean).join('.')])
    if (lista.length > 30) lista.shift()
  }
  return {
    sale: n => anotar('>', n),
    entra(n) {
      leidos = now()
      anotar('<', n)
    },
    datos() {
      datos = now()
    },
    texto() {
      const hace = t => t ? Math.round((now() - t) / 1000) + 's' : 'nunca'
      return 'datos hace ' + hace(datos) + ', leídos hace ' + hace(leidos) + ': ' + lista.map(([t, x]) => hace(t) + x).join(' ')
    }
  }
}

export function startWhatsApp({
  baileys,
  Voip,
  calls,
  queue,
  log,
  atender = false
}) {
  const colgado = crearColgado(log)
  const {
    default: makeWASocket,
    fetchLatestBaileysVersion,
    useMultiFileAuthState
  } = baileys
  async function start() {
    const {
      state,
      saveCreds
    } = await useMultiFileAuthState('./session-lukmi-nueva');
    if (!state.creds.registered && !state.creds.me) throw Error('sesión');
    const {
      version
    } = await fetchLatestBaileysVersion();
    const sock = makeWASocket({
      version,
      auth: state,
      logger,
      printQRInTerminal: false,
      syncFullHistory: false,
      markOnlineOnConnect: false
    });
    const rastro = crearRastro();
    const enviar = sock.sendNode;
    sock.sendNode = node => {
      rastro.sale(node);
      return enviar(node)
    };
    sock.ws?.on?.('message', rastro.datos);
    sock.ws?.on?.('frame', rastro.entra);
    const conexion = colgado.envolver(sock);
    sock.ev.on('creds.update', saveCreds);
    sock.ws?.on?.('CB:call', node => {
      const n = node?.content?.[0];
      log('SEÑAL', n?.tag, String(n?.attrs?.['call-id']).slice(-4))
    });
    let abierta = 0,
      closed = false,
      v;
    sock.ev.on('connection.update', async u => {
      if (closed) return;
      if (u.connection === 'close') {
        closed = true;
        conexion.cerrar();
        const code = u.lastDisconnect?.error?.output?.statusCode;
        queue.offline(v);
        const error = u.lastDisconnect?.error;
        log('WA desconectado', code, String(error?.message ?? '').slice(0, 60), error?.data?.wsCode ?? '', String(error?.data?.wsReason ?? '').slice(0, 40), abierta ? 'tras ' + Math.round((Date.now() - abierta) / 1000) + ' s' : '');
        log('DIAG corte', rastro.texto());
        calls.disconnected(v);
        if (sinRetorno.includes(code)) log('WA revisar sesión');
        else setTimeout(run, [408, 428, 503, 515].includes(code) ? 5000 : 30000);
        return;
      }
      if (u.connection !== 'open' || v) return;
      abierta = Date.now();
      conexion.abrir();
      try {
        v = new Voip(sock, {
          ffprobePath: 'ffprobe',
          voipLogLevel: 'warn',
          maxConcurrentCalls: 1
        });
        await v.listen();
        v.on('call_incoming', info => {
          if (closed) return;
          if (atender) return calls.incoming(v, info.callId);
          // Sin rechazarla, la entrante ocupa la línea y la siguiente llamada falla.
          log('ENTRANTE rechazada, LUKMI solo hace llamadas');
          Promise.resolve().then(() => v.rejectCall(info.callId)).catch(() => log('ERROR rechazar entrante'))
        });
        v.on('call_ended', info => {
          calls.ended(v, info?.callId);
        });
        v.on('call_inbound_audio', (arg, audio) => calls.inbound(v, arg, audio));

        if (!closed && typeof v.call === 'function' && sock.user?.id) {
          const self = sock.user.id.split(/[:@]/)[0];
          if (/^591[67]\d{7}$/.test(self)) queue.online(v, self)
        }
        if (!closed) log('WA conectado', calls.busy() ? 'llamada en curso' : atender ? 'ESPERANDO LLAMADAS' : 'LISTO PARA LLAMAR');
      } catch {
        log('ERROR al iniciar VoIP')
      }
    });
  }

  function run() {
    start().catch(e => {
      log('ERROR inicio, revisar sesión y conexión')
      if (e?.message !== 'sesión') setTimeout(run, 30000)
    })
  }
  run()
}
