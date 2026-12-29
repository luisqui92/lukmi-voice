import {
  createRequire
} from 'node:module'
import {
  resolve
} from 'node:path'
import {
  pathToFileURL
} from 'node:url'
import {
  readFileSync
} from 'node:fs'
import {
  loadKnowledge
} from './knowledge/sqlite.mjs'

// El directorio privado conserva las dependencias y el puente original de AWS.
export async function runtime() {
  const home = resolve(process.env.LUKMI_HOME || '/opt/lukmi-whatsapp-ia')
  process.chdir(home)
  const req = createRequire(resolve(home, 'package.json'))
  const load = name => import(pathToFileURL(req.resolve(name)).href)
  const [baileys, {
    default: Voip
  }, {
    GoogleGenAI
  }, bridge] = await Promise.all([
    load('@hiroosy/baileys-lite'), load('@hiroosy/baileys-lite/voip'), load('@google/genai'), load('./puente.mjs')
  ])
  const {
    haciaGemini,
    haciaWhatsApp
  } = bridge
  if (typeof haciaGemini !== 'function' || typeof haciaWhatsApp !== 'function') throw Error('Puente de audio incompleto')
  const apiKey = readFileSync('.gemini-key', 'utf8').trim()
  if (!apiKey) throw Error('Falta clave')
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      apiVersion: 'v1beta'
    }
  })
  return {
    baileys,
    Voip,
    ai,
    haciaGemini,
    haciaWhatsApp,
    context: loadKnowledge()
  }
}
