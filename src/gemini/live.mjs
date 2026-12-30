import {
  reset
} from '../audio/stream.mjs'
import {
  VOCES,
  instrucciones
} from './prompt.mjs'
import {
  apertura,
  sobreContacto
} from './apertura.mjs'
export function createLive({
  ai,
  context,
  getCurrent,
  now,
  finish,
  log,
  haciaWhatsApp
}) {
  function send(c, input) {
    if (!c.live || c.salida) return;
    try {
      c.live.sendRealtimeInput(input)
    } catch {
      recover(c, c.gen, 'envío')
    }
  }

  function recover(c, g, reason) {
    if (getCurrent() !== c || g !== c.gen) return;
    clearTimeout(c.watch);
    c.gen++;
    c.saluda = 0;
    const old = c.live;
    c.live = null;
    try {
      old?.close()
    } catch {}
    reset(c);
    log('GEMINI cierre', reason);
    if (c.salida || c.closing || c.retries++) return finish(c, 'Gemini no disponible');
    c.retry = setTimeout(() => connect(c), 600);
  }

  function transcribir(c, quien, texto) {
    if (!texto) return;
    const ultimo = c.dialogo.at(-1);
    if (ultimo?.quien === quien) ultimo.texto += texto;
    else c.dialogo.push({
      quien,
      texto
    });
  }
  async function connect(c) {
    if (getCurrent() !== c) return;
    const g = ++c.gen;
    let frase = "";
    const valid = () => getCurrent() === c && g === c.gen;
    c.watch = setTimeout(() => recover(c, g, 'tiempo de conexión'), 10000);
    try {
      const live = await ai.live.connect({
        model: 'gemini-3.8-live',
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: c.retries ? VOCES[0] : c.voz ?? VOCES[0]
              }
            }
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction: instrucciones(c.campana, context) + sobreContacto(c.contacto)
        },
        callbacks: {
          onopen: () => {
            if (valid()) log('GEMINI abierto')
          },
          onerror: () => recover(c, g, 'error'),
          onclose: e => recover(c, g, Number(e?.code) || 0),
          onmessage: m => {
            if (!valid()) return;
            const s = m.serverContent;
            if (s) {
              if (s.inputTranscription?.text?.trim()) c.oyo = now();
              transcribir(c, 'Contacto', s.inputTranscription?.text);
              transcribir(c, 'LUKMI', s.outputTranscription?.text);
            }
            if (!s || c.finalizado) return;
            if (s.interrupted && !c.salida) frase = '';
            if (s.interrupted && c.salida) return;
            frase = (frase + (s.outputTranscription?.text || '')).slice(-300);
            const texto = frase.toLowerCase().replace(/[^a-z]/g, '');
            if (!c.salida && (/^graciasportutiempo.{0,24}hastaluego$/.test(texto) || /te(vuelvoa|voya)?llam(o|ar|amos).{0,70}(hastaluego|hastapronto|chau|adis)$/.test(texto))) {
              c.salida = now();
              clearTimeout(c.bye);
              log('DESPEDIDA');
            }
            if (s.turnComplete) {
              frase = '';
              if (c.salida) c.finalizado = true;
            }
            if (s.interrupted) {
              reset(c);
              log('INTERRUPCIÓN');
              return
            }
            for (const p of s.modelTurn?.parts ?? []) {
              if (!p.inlineData?.data) continue;
              const pcm = haciaWhatsApp(Buffer.from(p.inlineData.data, 'base64'));
              if (!pcm.length) continue;
              if (c.saludo) c.saluda = now();
              c.saludo = 0;
              c.recibido = now();
              if (c.n + pcm.length > 16000 * 45) return finish(c, 'cola excesiva');
              if (!c.n) c.first = now();
              c.q.push(pcm);
              c.n += pcm.length;
              c.out += pcm.length;
            }
            if (s.turnComplete) {
              c.ready = true;
              c.saludado = true;
              log('TURNO terminado')
            }
          }
        }
      });
      if (!valid()) {
        live.close();
        return
      }
      clearTimeout(c.watch);
      c.live = live;
      if (c.closing) return finish(c, 'cierre');
      if (c.greeted) send(c, {
        text: 'Se recuperó el audio. Sin saludar, pide que repitan la última frase.'
      });
      else {
        c.greeted = true;
        c.saludo = now();
        c.pre = [];
        if (c.outgoing) send(c, {
          text: apertura(c.campana, c.contacto)
        });
        else send(c, {
          text: 'Di exactamente esto y escucha: ¡Hola! Soy la asistente virtual de LUKMI. ¿Cómo estás?'
        });
      }
      for (const a of c.pre.splice(0)) send(c, {
        audio: a
      });
    } catch {
      recover(c, g, 'conexión')
    }
  }
  return {
    connect,
    send
  }
}
