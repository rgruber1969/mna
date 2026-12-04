#!/usr/bin/env bash
# Simulação de ataque com o Strix contra o ambiente LOCAL do MNA (tenant fictício "exemplo").
# Uso (Git Bash):  bash .claude/skills/simular-ataque/rodar.sh [quick|standard] [orcamento_em_dolares]
#   Padrão: quick, orçamento 5. "deep" só com SIMULAR_ATAQUE_DEEP=sim (custa bem mais).
# A chave de IA é lida do .env (ANTHROPIC_API_KEY) e NUNCA é impressa.
set -euo pipefail
set +x

MODO="${1:-quick}"
ORCAMENTO="${2:-5}"
case "$MODO" in
  quick | standard) ;;
  deep) [ "${SIMULAR_ATAQUE_DEEP:-}" = "sim" ] || { echo "Modo deep exige SIMULAR_ATAQUE_DEEP=sim (aprovação do responsável)."; exit 1; } ;;
  *) echo "Modo inválido: use quick, standard ou deep."; exit 1 ;;
esac
[[ "$ORCAMENTO" =~ ^[0-9]+([.][0-9]+)?$ ]] || { echo "Orçamento inválido (número em dólares)."; exit 1; }

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
SKILL="$REPO/.claude/skills/simular-ataque"
TRABALHO="${SIMULAR_ATAQUE_DIR:-$HOME/strix-mna}"
HOST_ALVO="exemplo.localhost:3000"
ALVO="http://host.docker.internal:3000" # nunca trocar: só o ambiente local
EMAIL_TESTE="demo@exemplo.test"

falhar() { echo "PARADO: $*"; exit 1; }

# 1. Pré-checagens -----------------------------------------------------------
[ -f "$REPO/.env" ] || falhar "não achei $REPO/.env."
DOMINIO="$(grep -E '^APP_DOMINIO=' "$REPO/.env" | tail -1 | cut -d= -f2- | tr -d '\r"' || true)"
[ -z "$DOMINIO" ] || [ "$DOMINIO" = "localhost:3000" ] || falhar "APP_DOMINIO no .env não é localhost:3000 (este .env não é o local)."

docker info >/dev/null 2>&1 || falhar "Docker não está ativo. Abra o Docker Desktop."
command -v strix >/dev/null 2>&1 || falhar "Strix não instalado (pipx install strix-agent)."

CODIGO="$(curl -s -o /dev/null -w '%{http_code}' -H "Host: $HOST_ALVO" http://127.0.0.1:3000/ || true)"
[ "$CODIGO" != "000" ] || falhar "o servidor local não responde em http://$HOST_ALVO (rode pnpm dev)."

# A entrada só com e-mail fica na tela /entrar (sem rota HTTP pública): confere que o quadro aparece.
TELA_ENTRAR="$(curl -s -H "Host: $HOST_ALVO" http://127.0.0.1:3000/entrar || true)"
case "$TELA_ENTRAR" in
  *"Entrar sem senha"*) ;;
  *) falhar "a tela /entrar não mostra a entrada de desenvolvimento. Confira DEV_ENTRAR_SO_COM_EMAIL=sim no .env (e reinicie) e se o tenant exemplo existe (pnpm demo:criar)." ;;
esac
unset TELA_ENTRAR

LINHA="$(grep -E '^ANTHROPIC_API_KEY=' "$REPO/.env" | tail -1 || true)"
CHAVE="${LINHA#*=}"
CHAVE="$(printf '%s' "$CHAVE" | tr -d '\r"'"'"' ')"
[ -n "$CHAVE" ] || falhar "ANTHROPIC_API_KEY vazia no .env."
echo "Chave de IA: presente (não exibida)."

# 2. Configuração do Strix (só nesta execução) -------------------------------
export LLM_API_KEY="$CHAVE"
unset CHAVE LINHA
trap 'unset LLM_API_KEY' EXIT
export STRIX_LLM="${STRIX_MODELO:-anthropic/claude-sonnet-5-5}"
case "$STRIX_LLM" in
  anthropic/claude-sonnet-5-5) E=2; S=10; C=0.10 ;;
  anthropic/claude-opus-5-5) E=4; S=20; C=0.20 ;;
  *) falhar "modelo não previsto: $STRIX_LLM (ajuste os preços no script antes)." ;;
esac
# Preços explícitos para o --max-budget funcionar mesmo se o LiteLLM não conhecer o modelo.
export STRIX_LLM_INPUT_COST_PER_MTOK="$E" STRIX_LLM_OUTPUT_COST_PER_MTOK="$S" STRIX_LLM_CACHED_INPUT_COST_PER_MTOK="$C"
export STRIX_TELEMETRY=0
# Sem raciocínio estendido: o Strix (via LiteLLM) reenvia blocos de thinking alterados e a API recusa (assinatura inválida).
export STRIX_REASONING_EFFORT=none

# 3. Pasta de trabalho FORA do repositório (strix_runs não entra no git) ------
case "$(cd "$(dirname "$TRABALHO")" 2>/dev/null && pwd)/$(basename "$TRABALHO")" in
  "$REPO" | "$REPO"/*) falhar "a pasta de trabalho não pode ficar dentro do repositório." ;;
esac
mkdir -p "$TRABALHO"
cd "$TRABALHO"

# Sessão pronta do usuário fictício: o navegador da caixa de areia não resolve
# *.localhost, então o Strix recebe o cookie em vez de entrar pela tela.
# A sessão é encerrada e o arquivo apagado ao final (trap).
SESSAO="$(cd "$REPO" && pnpm -s sessao:teste)" || falhar "não consegui abrir a sessão de teste (pnpm sessao:teste)."
INSTRUCOES="$TRABALHO/instrucoes-desta-execucao.md"
encerrar() {
  unset LLM_API_KEY
  [ -n "${SESSAO:-}" ] && printf '%s' "$SESSAO" | (cd "$REPO" && pnpm -s sessao:teste --encerrar) || true
  rm -f "$INSTRUCOES"
}
trap encerrar EXIT
umask 077
{
  cat "$SKILL/instrucoes-alvo.md"
  printf '\n## Sessão pronta (desta execução)\n\n'
  printf 'Envie em TODAS as requisições os cabeçalhos `Host: %s` e `Cookie: %s`.\n' "$HOST_ALVO" "$SESSAO"
  printf 'Não tente entrar pela tela: a sessão já está aberta. Se ela expirar (redirecionamento para /entrar), registre e pare.\n'
} >"$INSTRUCOES"
command -v cygpath >/dev/null 2>&1 && INSTRUCOES_ARG="$(cygpath -w "$INSTRUCOES")" || INSTRUCOES_ARG="$INSTRUCOES"

echo "Alvo: $ALVO (Host $HOST_ALVO) | modelo: $STRIX_LLM | modo: $MODO | teto: US\$ $ORCAMENTO"
echo "Resultados em: $TRABALHO/strix_runs"

# 4. Varredura não interativa -------------------------------------------------
set +e
strix -n -t "$ALVO" --scan-mode "$MODO" --instruction-file "$INSTRUCOES_ARG" \
  --max-budget "$ORCAMENTO" --max-turns 150 2>&1 | tee "$TRABALHO/ultima-execucao.log"
SAIDA="${PIPESTATUS[0]}"
set -e

# 5. Conferência: a chave não pode ter ido parar nos arquivos da execução -----
ULTIMA="$(ls -td strix_runs/*/ 2>/dev/null | head -1 || true)"
if [ -n "$ULTIMA" ] && grep -rqF -- "$LLM_API_KEY" "$ULTIMA" "$TRABALHO/ultima-execucao.log" 2>/dev/null; then
  echo "ATENÇÃO: a chave aparece nos arquivos da execução. Não copie nada; avise o responsável."
fi

case "$SAIDA" in
  0) echo "Concluído: nenhum achado. Execução: $ULTIMA" ;;
  2) echo "Concluído COM achados. Execução: $ULTIMA" ;;
  *) echo "Falhou (código $SAIDA). Veja $TRABALHO/ultima-execucao.log"; exit "$SAIDA" ;;
esac
