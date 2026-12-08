# MNA: pendências em ordem

Lista de trabalho das decisões pendentes, na ordem combinada com o
responsável. Ao concluir um item, marcar `[x]` e indicar onde ficou
registrado.

## Em ordem

- [x] **1. Skill "registrar ADR"**: aprovada e criada em
      `.claude/skills/registrar-adr/SKILL.md`.
- [x] **2. Checklist ASVS nível 2**: aprovado em
      `docs/seguranca/asvs-checklist.md` (215 aplica, 18 n/a, 20 futuro
      MCP; WebSocket descartado no questionário 2).
- [x] **3. Questionários de definição**: respondidos em
      `perguntas-fase2.md` e incorporados a `dominio.md`,
      `perfis-e-permissoes.md` (lista de acesso por versão), ADR-0013
      (adendo), `escopo-v1.md` e `backlog-futuro.md`.
- [x] **4. Relembrar o conceito da decisão "Neon em São Paulo na
      produção"**: explicado em 2026-11-17 (região = local físico do
      servidor; motivos: LGPD, latência, coerência com AWS São Paulo;
      escolhida na criação do banco).
- [x] **5. Escopo da versão 1**: V1 = demonstração completa, 23
      funcionalidades reais e 8 simuladas com aviso (`escopo-v1.md`);
      estimativas revisadas (item 15 valor Alto; item 31 esforço M).
- [x] **6. Valuation**: respondido em `perguntas-valuation.md` e
      incorporado a `dominio.md` (valuation, ofertas, catálogo de
      documentos), `escopo-v1.md` (itens 12, 18 e 32) e `backlog-futuro.md`.
- [x] **7. Negócios (item 8)**: respondido em `perguntas-negocios.md` e
      incorporado a `dominio.md` (negócio, empresa, tela principal) e
      `perfis-e-permissoes.md` (coordenador inclui pessoas).

## Para completar na V1

- [x] **API REST de empresas, pessoas e cadastros (item 25):** feita em
      2026-11-22 com as chaves de API (rotas v1; ver autenticacao-e-sessao.md).

## Antes da v0 (dados reais da DRW)

Roteiro em `publicacao-v0-drw.md`.

- [ ] **Papel do Neon com BYPASSRLS para a cópia do banco:** confirmar se o
      plano gratuito permite; sem isso, a cópia diária precisa de outra
      saída, a decidir.
- [ ] **Teste de restauração da cópia do banco:** fazer e anotar a data em
      `publicacao-v0-drw.md`.
- [ ] **Termo da v0 assinado pela DRW:** minuta em
      `juridico/termo-versao-restrita-v0.md`.

## Antes da produção

- [x] **Cofre AWS KMS (ADR-0017):** programado em 2026-12-08
      (`services/cripto/cofre-kms.ts`); falta só criar a chave na AWS.

- [x] **Antivírus real na produção (ADR-0016):** ClamAV programado em
      2026-12-08 (verifica antes de criptografar). Texto original: hoje só o verificador
      simulado (`services/antivirus.ts`). Atenção: os anexos do cadastro são
      verificados **antes** de serem criptografados; um verificador que
      lê o armazenamento (GuardDuty no S3) não enxerga arquivos
      criptografados. Para eles, verificar no servidor antes da
      criptografia (ex.: área de quarentena temporária ou ClamAV).

- [ ] **Resumos automáticos com IA ou sem IA** (mensagens e histórico de
      documento): na produção, manter o resumo local sem IA (já usado no
      desenvolvimento e na demonstração) ou adotar IA, decidindo provedor e
      confidencialidade.

- [ ] **Remetente próprio na produção (ADR-0032):** ligar o provedor
      `EMAIL_DOMINIOS=ses` pela API do Amazon SES (cadastrar a identidade do
      domínio, ler os tokens DKIM e a situação da verificação; remover ao
      trocar ou apagar). Hoje só o provedor simulado; na produção, a tela
      recusa configurar com mensagem clara.

- [ ] **Foto da conta na anonimização (item 23 da V1):** ao excluir ou
      anonimizar uma conta, apagar também a foto do armazenamento.

## Dependem de terceiros ou de tempo

- [ ] **Nome comercial, marca (INPI) e domínio do produto**: pesquisa do
      responsável; prazo: antes da produção com usuários reais
      (`ambientes-e-dominios.md`).
- [ ] **Base legal dos dados de funcionários das empresas-alvo** (hoje
      "contrato, a validar"): confirmar com o jurídico, por exemplo a BT
      (`dados-pessoais.md`).
- [ ] **Sistemas externos que vão consumir a API**: a identificar.
- [ ] **DMARC em `rgruber.com.br`**: configurar no Registro.br ao montar a
      demonstração (passo a passo pelo Claude).

## Resolvidas

- [x] **Perfil global no tenant, por deal, ou ambos**: ambos, com alcance
      obrigatório por etapa/subetapa (ADR-0013;
      `perfis-e-permissoes.md`).
