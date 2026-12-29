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

export function startWhatsApp({
  baileys,
  Voip,
  calls,
  queue,
  log
}) {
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
    sock.ev.on('creds.update', saveCreds);
    let closed = false,
      v;
    sock.ev.on('connection.update', async u => {
      if (closed) return;
      if (u.connection === 'close') {
        closed = true;
        const code = u.lastDisconnect?.error?.output?.statusCode;
        queue.offline(v);
        log('WA desconectado', code);
        calls.disconnected(v);
        if ([408, 428, 503, 515].includes(code)) setTimeout(run, 5000);
        else log('WA revisar sesión');
        return;
      }
      if (u.connection !== 'open' || v) return;
      try {
        v = new Voip(sock, {
          ffprobePath: 'ffprobe',
          voipLogLevel: 'warn',
          maxConcurrentCalls: 1
        });
        await v.listen();
        v.on('call_incoming', info => {
          if (!closed) calls.incoming(v, info.callId)
        });
        v.on('call_ended', info => {
          calls.ended(v, info?.callId);
        });
        v.on('call_inbound_audio', (arg, audio) => calls.inbound(v, arg, audio));

        if (!closed && typeof v.call === 'function' && sock.user?.id) {
          const self = sock.user.id.split(/[:@]/)[0];
          if (/^591[67]\d{7}$/.test(self)) queue.online(v, self)
        }
        if (!closed) log('WA conectado', calls.busy() ? 'llamada en curso' : 'ESPERANDO LLAMADAS');
      } catch {
        log('ERROR al iniciar VoIP')
      }
    });
  }

  function run() {
    start().catch(() => log('ERROR inicio, revisar sesión y conexión'))
  }
  run()
}
