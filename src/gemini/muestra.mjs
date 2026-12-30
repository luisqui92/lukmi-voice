import {
  MODELO,
  VOCES,
  instrucciones
} from './prompt.mjs'

const FRASE = 'Hola, soy la asistente virtual de LUKMI. Qué lindo lo que haces. Cuéntame, ¿qué te gustaría promocionar en nuestra pantalla?'

export function wav(pcm, ritmo) {
  const h = Buffer.alloc(44)
  h.write('RIFF', 0)
  h.writeUInt32LE(36 + pcm.length, 4)
  h.write('WAVEfmt ', 8)
  h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20)
  h.writeUInt16LE(1, 22)
  h.writeUInt32LE(ritmo, 24)
  h.writeUInt32LE(ritmo * 2, 28)
  h.writeUInt16LE(2, 32)
  h.writeUInt16LE(16, 34)
  h.write('data', 36)
  h.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([h, pcm])
}

// Para oír una voz en el panel sin llamar a nadie. No toca las llamadas: usa su propia conexión con Gemini.
export function crearMuestra({
  ai,
  haciaWhatsApp,
  ocupada = () => false,
  espera = 20000
}) {
  let pidiendo = false
  return async ({
    voz,
    pura
  }) => {
    if (!VOCES.includes(voz)) throw Error('Elige una voz de la lista')
    if (ocupada()) throw Error('Hay una llamada en curso. Prueba la voz cuando termine.')
    if (pidiendo) throw Error('Todavía se está preparando la muestra anterior')
    pidiendo = true
    let live, t
    try {
      const partes = []
      await new Promise((si, no) => {
        t = setTimeout(() => no(Error('Gemini tardó demasiado')), espera)
        const mal = () => no(Error('Gemini no pudo usar esa voz'))
        ai.live.connect({
          model: MODELO,
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName: voz
                }
              }
            },
            // «Pura» es Gemini sin ninguna indicación nuestra.
            ...(!pura && {
              systemInstruction: instrucciones(null, '')
            })
          },
          callbacks: {
            onerror: mal,
            onclose: mal,
            onmessage(m) {
              for (const p of m.serverContent?.modelTurn?.parts ?? [])
                if (p.inlineData?.data) partes.push(Buffer.from(p.inlineData.data, 'base64'))
              if (m.serverContent?.turnComplete) partes.length ? si() : mal()
            }
          }
        }).then(l => {
          live = l
          l.sendRealtimeInput({
            text: 'Di solo esto: ' + FRASE
          })
        }).catch(mal)
      })
      if (pura) return wav(Buffer.concat(partes), 24000)
      // Igual que en una llamada: pedazo por pedazo, por el mismo conversor.
      const trozos = partes.map(p => haciaWhatsApp(p)),
        pcm = Buffer.alloc(trozos.reduce((n, x) => n + x.length, 0) * 2)
      let i = 0
      for (const x of trozos)
        for (const v of x) pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), i++ * 2)
      return wav(pcm, 16000)
    } finally {
      clearTimeout(t)
      pidiendo = false
      try {
        live?.close()
      } catch {}
    }
  }
}
