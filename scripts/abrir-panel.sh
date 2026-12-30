#!/usr/bin/env bash
# Abre el panel en todos tus dispositivos con Tailscale, sin túnel. Nadie más puede entrar.
set -euo pipefail
cd "$(dirname "$0")/.."
export DATOS=${LUKMI_DATOS:-$HOME/.lukmi-voice}

[ "$(id -u)" -ne 0 ] || { echo 'Ejecútalo con tu usuario, sin sudo.'; exit 1; }
command -v tailscale > /dev/null || { echo 'Este servidor no tiene Tailscale.'; exit 1; }

actual=$(sudo tailscale serve status --json)
if [[ $actual != *'"http://127.0.0.1:8176"'* ]]; then
  if [[ $actual == *'"TCP"'* || $actual == *'"Web"'* || $(ss -ltn) == *':443 '* ]]; then
    echo 'Este servidor ya usa la puerta 443 para otra cosa. No cambié nada.'
    exit 1
  fi
  echo 'Si aparece un enlace, ábrelo, acepta HTTPS y vuelve aquí.'
  sudo tailscale serve --bg --https=443 http://127.0.0.1:8176
fi

tailscale status --json | node -e '
const fs = require("node:fs"), s = JSON.parse(fs.readFileSync(0, "utf8"))
const host = s.Self.DNSName.replace(/\.$/, "").toLowerCase(), usuario = s.User?.[s.Self.UserID]?.LoginName
if (s.Self.Tags?.length || !usuario || !host.endsWith(".ts.net")) {
  console.log("No pude saber quién es el dueño en Tailscale. El panel sigue cerrado.")
  process.exit(1)
}
fs.mkdirSync(process.env.DATOS, { recursive: true, mode: 0o700 })
const f = process.env.DATOS + "/panel.json"
fs.writeFileSync(f + ".nuevo", JSON.stringify({ host, usuario }), { mode: 0o600 })
fs.renameSync(f + ".nuevo", f)
console.log("PANEL ABIERTO solo para " + usuario + "\nhttps://" + host)
'
