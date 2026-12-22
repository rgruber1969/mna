#!/usr/bin/env bash
# Atualiza a produção v0 com a versão do GitHub (ADR-0034).
# Uso, na máquina:  bash /opt/mna/deploy/atualizar.sh
#
# A máquina tem 12 GB e, com o editor de Word, a aplicação e o antivírus no
# ar, sobra pouco para o "next build". Em 2026-12-14 uma montagem com tudo
# ligado esgotou a memória e travou a máquina (reinício forçado). Por isso:
#   1. baixa a versão nova (só avança; nunca mistura alterações locais);
#   2. monta a imagem nova com o editor de Word pausado (os usuários seguem
#      usando a versão anterior enquanto isso; só o editor fica fora);
#   3. troca a aplicação pela nova e religa o editor;
#   4. confere /api/status.
# A máquina também tem 6 GB de área de troca (/swapfile) como reserva.
set -euo pipefail
cd /opt/mna
COMPOSE=(docker compose -f deploy/docker-compose.producao.yml --env-file .env.producao)

echo "== 1. Baixando a versão do GitHub"
ANTES=$(git rev-parse HEAD)
git pull --ff-only
git log --oneline -1

echo "== 2. Montando a imagem nova (editor de Word pausado)"
"${COMPOSE[@]}" stop editor-docx
trap '"${COMPOSE[@]}" start editor-docx >/dev/null' EXIT
nice -n 10 "${COMPOSE[@]}" build aplicacao

echo "== 3. Trocando a aplicação e religando o editor"
"${COMPOSE[@]}" up -d
trap - EXIT
# O Caddyfile é montado como arquivo único: o "git pull" grava um arquivo novo e o
# contêiner continua vendo o antigo (nem "caddy reload" resolve). Mudou: recria o
# "web" (alguns segundos sem HTTPS; os certificados ficam no volume).
# Obs.: mudanças neste próprio script só valem na atualização seguinte (o bash já
# leu a versão antiga).
if ! git diff --quiet "$ANTES" HEAD -- deploy/Caddyfile; then
  "${COMPOSE[@]}" up -d --force-recreate web
  echo "OK: Caddyfile novo aplicado (contêiner web recriado)."
fi

echo "== 4. Conferindo"
for _ in $(seq 1 30); do
  if curl -fsS -o /dev/null "https://${APP_DOMINIO:-mna.rgruber.com.br}/api/status"; then
    echo "OK: aplicação respondendo."
    # Avisa o Inngest (nuvem) das funções da versão nova: o mesmo que o botão
    # "Resync" do painel. Sem isso, função nova ou alterada não roda.
    if curl -fsS -o /dev/null -X PUT "https://${APP_DOMINIO:-mna.rgruber.com.br}/api/inngest"; then
      echo "OK: funções registradas no Inngest."
    else
      echo "ATENÇÃO: registro no Inngest falhou; use \"Resync\" no painel do Inngest." >&2
    fi
    docker image prune -f >/dev/null
    exit 0
  fi
  sleep 5
done
echo "ATENÇÃO: /api/status não respondeu em 2,5 minutos; ver: ${COMPOSE[*]} logs aplicacao" >&2
exit 1
