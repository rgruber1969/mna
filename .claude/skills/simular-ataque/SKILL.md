---
name: simular-ataque
description: Simula um ataque (teste de intrusão automatizado) com o Strix
  contra o ambiente LOCAL do MNA, no tenant fictício "exemplo", usando a
  chave de IA do responsável lida do .env, e registra o relatório em
  docs/seguranca/strix-AAAA-MM-DD.md conferido com o checklist ASVS. Use
  quando o responsável pedir "simular ataque", "pentest", "rodar o Strix" ou
  "teste de intrusão". Nunca contra produção ou endereços externos.
---

# Simular ataque (Strix)

O Strix (https://github.com/usestrix/strix) é um conjunto de agentes de IA
que age como um atacante: navega, manda requisições, tenta explorar falhas
e só relata o que conseguiu comprovar. Roda dentro de um contêiner Docker
("caixa de areia") e paga a IA com a nossa chave.

Arquivos desta pasta:
- `rodar.sh`: pré-checagens, leitura da chave sem exibir, varredura.
- `instrucoes-alvo.md`: escopo, login de teste e prioridades passados ao
  Strix (`--instruction-file`). Alterou o escopo? Edite este arquivo.

## Antes de começar
- **Custo:** avise o responsável ANTES de rodar e espere o "sim": cada
  varredura gasta alguns dólares da chave dele (estimativa: `quick` ~US$ 2
  a 5; `standard` ~US$ 10 a 30; `deep` pode passar de US$ 50). A
  documentação do Strix não publica valores; o teto é o `--max-budget`
  (padrão do script: US$ 5).
- **Primeira rodada:** modo `quick`, modelo `anthropic/claude-sonnet-5-5`
  (US$ 2 / US$ 10 por milhão de tokens de entrada/saída), teto US$ 5.
  `standard` só depois de ler o resultado da primeira; `deep` e Opus só com
  aprovação explícita.
- **Limitação conhecida:** segundo a documentação do Strix, testes ofensivos
  com modelos Claude exigem inscrição no Cyber Verification Program da
  Anthropic; sem ela os filtros de segurança recusam boa parte das tarefas.
  Se a varredura terminar cedo com recusas, pare e informe; trocar de
  provedor de IA é decisão do responsável.

## Passos
1. **Pré-checagens** (o `rodar.sh` repete todas e para na primeira falha):
   - Docker ativo: `docker info` sem erro.
   - Servidor local: `pnpm dev` no ar; `curl -s -o /dev/null -w '%{http_code}' -H 'Host: exemplo.localhost:3000' http://127.0.0.1:3000/` diferente de `000`.
   - Tenant "exemplo" e usuário `demo@exemplo.test`: se não existirem, rode
     `pnpm demo:criar` (ATENÇÃO: recria o tenant "exemplo" do zero; pergunte
     antes se ele já tiver dados que o responsável queira manter).
   - `.env`: `APP_DOMINIO=localhost:3000` e `DEV_ENTRAR_SO_COM_EMAIL=sim`
     (entrada de teste só com e-mail; reinicie com `pnpm dev:reiniciar` se
     mudar).
   - Chave presente SEM mostrá-la:
     `grep -qE '^ANTHROPIC_API_KEY=.+' .env && echo presente || echo ausente`.
     Nunca use `cat .env`, `grep` que imprima a linha ou `echo $LLM_API_KEY`.
   - Python 3.12+ e pipx: `python --version` e `pipx --version`.
2. **Instalação** (uma vez; sem administrador):
   - Sem Python: passe ao responsável `winget install Python.Python.3.12`
     (instalação por usuário; se pedir administrador, ele executa).
   - `python -m pip install --user pipx` e `python -m pipx ensurepath`
     (reabrir o terminal); depois `pipx install strix-agent`.
   - Conferir: `strix --version`. Atualizar: `pipx upgrade strix-agent`.
   - Qualquer passo que peça administrador ou reinício: passe o comando ao
     responsável em vez de executar.
   - Na primeira varredura o Strix baixa a imagem
     `ghcr.io/usestrix/strix-sandbox` (alguns GB): avise antes.
3. **Rodar** (Git Bash, na raiz do projeto):
   ```bash
   bash .claude/skills/simular-ataque/rodar.sh quick 5
   ```
   O script lê `ANTHROPIC_API_KEY` do `.env` para `LLM_API_KEY` só no
   processo, define `STRIX_LLM`, os preços (para o teto funcionar),
   `STRIX_TELEMETRY=0`, e executa em `~/strix-mna` (fora do repositório):
   `strix -n -t http://host.docker.internal:3000 --scan-mode quick --instruction-file <esta pasta>/instrucoes-alvo.md --max-budget 5 --max-turns 150`.
   Outro modelo: `STRIX_MODELO=anthropic/claude-opus-5-5` (com aprovação).
4. **Login de teste:** o Strix não tem campo próprio de credenciais, e o
   navegador da caixa de areia não resolve `*.localhost`. Por isso o
   `rodar.sh` abre antes uma sessão de `demo@exemplo.test` (`pnpm
   sessao:teste`, mesma entrada de desenvolvimento da tela `/entrar`, com as
   mesmas travas e auditoria) e junta o cookie às instruções num arquivo
   temporário em `~/strix-mna`. Ao final, encerra a sessão e apaga o arquivo.
   Nunca coloque a conta real do responsável, contas do tenant BT ou senhas
   reais nas instruções. Para testar dois perfis (IDOR entre usuários), crie
   outro usuário fictício `@exemplo.test` no tenant "exemplo" e acrescente-o.
5. **Ler o resultado:**
   - Código de saída: 0 = sem achados; 2 = achados; 1 = erro (Docker, chave,
     configuração). Log em `~/strix-mna/ultima-execucao.log`.
   - Arquivos em `~/strix-mna/strix_runs/<execução>/` (relatório e
     `events.jsonl`). Painel: `cd ~/strix-mna && strix view` (abre em
     127.0.0.1 com link com token: não compartilhe o link).
   - Leia cada achado e confirme no código antes de registrar; o Strix pode
     errar. Descarte o que for da entrada de desenvolvimento.
6. **Registrar** em `docs/seguranca/strix-AAAA-MM-DD.md` (data de hoje),
   no estilo de `docs/seguranca/revisao-2026-12.md`:
   - Cabeçalho: data, commit, modelo, modo, teto, custo real informado pelo
     Strix, alvo (`exemplo.localhost:3000`), escopo e limitações.
   - Tabela-resumo: `# | Severidade | Achado | Situação` (confirmado,
     falso positivo, a verificar).
   - Por achado, em português: o que é, rota, evidência resumida (sem
     cookies, tokens nem dados pessoais), correção sugerida e requisito ASVS
     correspondente de `docs/seguranca/asvs-checklist.md` (número e se o
     checklist precisa mudar de situação).
   - Achados já conhecidos da revisão anterior: citar o número (ex.: A1).
   - Não copie arquivos de `strix_runs` para o repositório.
   - Commit: `docs(seguranca): simulação de ataque com o Strix (AAAA-MM-DD)`.
     Correções viram tarefas separadas, com aprovação.
7. **Responder** com: custo gasto, número de achados por severidade, os
   confirmados com a correção sugerida e o link do relatório.

## Nunca
- Rodar contra produção, demonstração (`mna.rgruber.com.br`), o tenant BT,
  `admin.` ou qualquer endereço externo; o alvo fixo do `rodar.sh` não muda.
- Usar a conta real do responsável ou dados reais; só `@exemplo.test`.
- Mostrar, copiar ou gravar a chave (chat, log, arquivo do repositório,
  `~/.strix/cli-config.json`); nem passá-la por `--instruction` ou
  `--workspace-file`.
- Passar a pasta do repositório como alvo (`-t ./`): o `.env` com chaves
  iria para a caixa de areia.
- Rodar sem avisar o custo e receber o "sim"; subir o teto, usar `deep` ou
  Opus sem aprovação.
- Instalar algo que exija administrador; passar o comando ao responsável.
- `git add -A`: commitar só o relatório.
