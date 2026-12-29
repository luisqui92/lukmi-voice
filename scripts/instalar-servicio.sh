#!/usr/bin/env bash
# Deja LUKMI encendido en el servidor: arranca con la máquina y vuelve si se cae.
set -euo pipefail
cd "$(dirname "$0")/.."
carpeta=$(pwd)
nodo=$(command -v node)
casa=${LUKMI_HOME:-/opt/lukmi-whatsapp-ia}
unidad=/etc/systemd/system/lukmi-voice.service

[ "$(id -u)" -ne 0 ] || { echo 'Ejecutalo con tu usuario, sin sudo.'; exit 1; }
[ -d "$casa" ] || { echo "No existe $casa"; exit 1; }
if ! systemctl is-active --quiet lukmi-voice && [[ $(ss -ltn) == *'127.0.0.1:8176 '* ]]; then
  echo 'El panel ya está abierto en otra ventana. Cerralo con Ctrl+C y repetí.'
  exit 1
fi
sudo tee "$unidad" > /dev/null <<FIN
[Unit]
Description=LUKMI Voice
Wants=network-online.target
After=network-online.target

[Service]
User=$(id -un)
WorkingDirectory=$carpeta
Environment="PATH=$(dirname "$nodo"):/usr/local/bin:/usr/bin:/bin"
Environment="LUKMI_HOME=$casa"
Environment=LUKMI_RELAY_EXPERIMENTAL=1
ExecStart="$nodo" src/main.mjs
Restart=always
RestartSec=10
TimeoutStopSec=15

[Install]
WantedBy=multi-user.target
FIN
sudo systemctl daemon-reload
sudo systemctl enable --quiet lukmi-voice
sudo systemctl restart lukmi-voice
for _ in $(seq 30); do
  sleep 1
  vez=$(systemctl show -p InvocationID --value lukmi-voice)
  if [[ $(sudo journalctl _SYSTEMD_INVOCATION_ID="$vez" --no-pager -o cat) == *'WA conectado'* ]]; then
    echo 'LUKMI ENCENDIDO. Ya podés cerrar Termux.'
    exit 0
  fi
done
echo 'Todavía no conectó. Últimas líneas:'
sudo journalctl -u lukmi-voice -n 20 --no-pager -o cat
exit 1
