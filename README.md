# LUKMI Voice

Panel privado de llamadas de WhatsApp con Gemini Live. La rama main separa los componentes de la V5.3. La etiqueta v5.3-panel conserva el panel y las pruebas originales. El diagnóstico V5.4 queda disponible por separado.

## Probar sin llamar

Usá Node 22.15 o superior y Git. Ejecutá `npm test`. Las pruebas usan el código modular, dobles de WhatsApp y Gemini y puertos temporales de loopback. Funcionan sin instalar paquetes ni abrir la sesión privada.

## Módulos

| Ruta | Responsabilidad |
| --- | --- |
| src/main.mjs | Inicio del panel y del ciclo de la cola |
| src/runtime.mjs | Carga de dependencias y recursos privados |
| src/panel | Panel web, validación HTTP y estado |
| src/queue | Listas, validación de números, pausa y marcación secuencial |
| src/calls | Sesión activa, límites, despedida y limpieza |
| src/whatsapp | Conexión, eventos y reconexión de Baileys, y relay experimental |
| src/gemini | Instrucciones y sesión Live |
| src/audio | Flujo PCM, búfer de salida y recepción |
| src/knowledge | Lectura de SQLite al arrancar |
| scripts/diagnostico.mjs | Contadores del relay en memoria antes de la limpieza |

## Ejecutar en el servidor existente

La carpeta de código puede estar en ~/lukmi-voice. LUKMI_HOME apunta a la instalación privada existente y por defecto vale /opt/lukmi-whatsapp-ia. El proceso usa ese directorio de trabajo. Allí deben estar los siguientes recursos.

- node_modules con @hiroosy/baileys-lite 0.4.3 y la instalación existente de @google/genai
- puente.mjs con las funciones haciaGemini y haciaWhatsApp
- .gemini-key y session-lukmi-nueva vinculada
- database/asistente.db con la tabla conocimiento y las columnas clave y valor

También requiere sqlite3, ffmpeg y ffprobe en PATH. El puente de conversión original y las versiones exactas de todas las dependencias privadas quedan pendientes de incorporar para poder desplegar desde cero.

Con la cola pausada y sin llamadas activas, detené el proceso anterior antes de ejecutar una sola instancia con `npm start` o `npm run diagnostico`. El panel escucha en 127.0.0.1:8176. Conservá el túnel SSH. Las listas residen en memoria y se pierden al reiniciar. Para volver, detené la versión modular y ejecutá el comando anterior desde el directorio privado.

## Estado

Falta validar en AWS la integración real. Se mantiene abierto el problema intermitente de llamadas salientes sin audio entrante. Si una llamada saliente no recibe ningún paquete de audio en 8 segundos, LUKMI cuelga, espera 5 segundos y reintenta ese número una sola vez. Si vuelve a faltar audio, marca «Sin audio» y pausa la lista. Si cuelga el contacto, no se lo vuelve a llamar.

LUKMI_RELAY_EXPERIMENTAL=1 activa un cambio en memoria del relay de @hiroosy/baileys-lite, sin tocar node_modules. Descarta los relays que rechazan el registro cuando otro lo aceptó, para no anunciarlos al contacto. Si el contacto anuncia un relay que no está en la lista propia, intenta registrarse con él. También agrega líneas DIAG sin claves ni números. Está desactivado por defecto y falta validarlo con llamadas reales. La etiqueta v5.3-panel sirve para comparar fuentes, no contiene credenciales ni una instalación completa.

## GitHub privado

En una máquina con GitHub CLI autenticado como propietario, dentro del clon y con el nombre libre, ejecutá estos comandos solo cuando quieras publicar el código.

```bash
git status --short
git log --oneline --decorate
gh repo create lukmi-voice --private --source=. --remote=origin --push
git push origin v5.3-panel v5.3-modular.1
```

Para cada cambio usá una rama, ejecutá las pruebas y revisá los archivos preparados con git diff --cached. Mantené claves, contactos, registros, bases de datos y sesiones fuera del repositorio.
