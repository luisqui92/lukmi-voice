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

Con la cola pausada y sin llamadas activas, detené el proceso anterior antes de ejecutar una sola instancia con `npm start` o `npm run diagnostico`. El panel escucha en 127.0.0.1:8176. Conservá el túnel SSH. La lista se guarda en ~/.lukmi-voice/lista.json (o LUKMI_LISTA) y tras un reinicio queda en pausa. Un número que estaba en llamada queda en «Revisar» y no se vuelve a llamar. Para volver, detené la versión modular y ejecutá el comando anterior desde el directorio privado.

## Resultados, horario y no llamar

Al terminar cada llamada, Gemini la clasifica y la resume en una frase. No se guarda el audio ni el diálogo. En `~/.lukmi-voice` (o LUKMI_DATOS) quedan `historial.jsonl`, `no-llamar.json` y `ajustes.json`. Quien pide que no lo llamen más se agrega solo a «No llamar». Si ese archivo no se puede leer, LUKMI no llama a nadie. El horario usa la hora de Bolivia.

## Campañas

En el panel, cada campaña tiene empresa, saludo, objetivo e información, y se elige al armar la lista. Se guardan en `~/.lukmi-voice/campanas.json`. La campaña principal usa además la base SQLite. Si una campaña se borra o no se puede leer, sus números quedan en «Revisar» y no se los llama.

## Memoria y ventas

Después de cada conversación se guarda una sola nota corta por número y por campaña en `~/.lukmi-voice/memoria.json`. Nunca se usa en otra campaña, vence a los 90 días y se borra desde el panel. Si la campaña tiene una oferta cargada, LUKMI intenta cerrar la venta con ese precio y la marca como «Aceptó, falta pago». El cobro no es automático.

## Panel en varios dispositivos

`bash scripts/abrir-panel.sh` publica el panel dentro de tu red de Tailscale, en una dirección HTTPS fija, y después hay que reiniciar LUKMI. Solo entra el dueño del servidor en Tailscale. No se abre a internet. El túnel SSH sigue funcionando. Para cerrarlo: `sudo tailscale serve --https=443 off`, borrar `~/.lukmi-voice/panel.json` y reiniciar.

## Volver a llamar

Si el contacto pide que lo llamen en un momento concreto («en 5 minutos», «mañana a las 3»), LUKMI lo agenda en `~/.lukmi-voice/agenda.json` y llama sola a esa hora, una vez, dentro del horario. Si hay una lista en pausa, espera a que se continúe. Se cancela desde el panel.

## Grabaciones

Se activan en Ajustes y vienen apagadas. El servidor mezcla las dos voces solo en memoria (máximo 40 MB y 2 horas) y el panel las retira al terminar cada llamada, las comprime en Opus y las guarda en el navegador de ese dispositivo. No se escribe audio en el disco del servidor. Si se borran los datos del navegador, se pierden.

## Dejarlo encendido

`bash scripts/instalar-servicio.sh` instala el servicio de systemd `lukmi-voice`, que arranca con el servidor y vuelve si se cae. Usa sudo. Los registros se ven con `journalctl -u lukmi-voice`. Para apagarlo, `sudo systemctl disable --now lukmi-voice`. Después de cambiar el código, repetí el mismo comando con la lista en pausa.

## Estado

LUKMI solo hace llamadas: rechaza las entrantes para que no ocupen la línea. Para atenderlas, iniciá con `LUKMI_ATENDER=1`.

Falta validar en AWS la integración real. Se mantiene abierto el problema intermitente de llamadas salientes sin audio entrante. Si una llamada saliente no recibe ningún paquete de audio en 8 segundos, LUKMI cuelga, espera 5 segundos y reintenta ese número una sola vez. Si vuelve a faltar audio, marca «Sin audio» y pausa la lista. Si cuelga el contacto, no se lo vuelve a llamar.

LUKMI_RELAY_EXPERIMENTAL=1 detecta, sin tocar node_modules, el error 452 del relay por el que entra la voz. Si ocurre antes de que atiendan, LUKMI corta y vuelve a marcar hasta 3 veces, con 5 segundos entre intentos. Después marca «Sin audio» y pausa la lista. Está desactivado por defecto.

## GitHub privado

En una máquina con GitHub CLI autenticado como propietario, dentro del clon y con el nombre libre, ejecutá estos comandos solo cuando quieras publicar el código.

```bash
git status --short
git log --oneline --decorate
gh repo create lukmi-voice --private --source=. --remote=origin --push
git push origin v5.3-panel v5.3-modular.1
```

Para cada cambio usá una rama, ejecutá las pruebas y revisá los archivos preparados con git diff --cached. Mantené claves, contactos, registros, bases de datos y sesiones fuera del repositorio.
