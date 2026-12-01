---
status: aceito
date: 2026-11-29
decision-makers: Ricardo Gruber
scope: plataforma
---

# IA externa nas perguntas ao sistema, etapa 1: só dados não pessoais, ligada por tenant

## Contexto e problema

A aplicação tem um "Pergunte ao sistema" que responde perguntas em
português com os dados que a pessoa já vê. Até agora ele funciona sem IA,
por palavras-chave, e entende poucas formas de perguntar. Uma IA externa
(provedor na nuvem) entende qualquer pergunta e junta dados de várias
consultas, mas os dados usados na resposta saem do servidor, em geral para
fora do Brasil. Como usar IA externa sem expor dados pessoais nem
informação sigilosa dos processos?

## Fatores de decisão

* LGPD e sigilo dos processos: transferência internacional, contrato com o
  provedor, aviso aos tenants e acordos de confidencialidade que podem
  proibir o envio (ADR-0006, ADR-0007).
* A IA nunca pode ver mais do que a pessoa que pergunta (premissa
  "autenticação ≠ autorização").
* Instruções escondidas em documentos ("ignore as regras…") não podem
  levar a escrita nem a vazamento.
* Respostas podem errar: precisam mostrar a origem e trazer aviso.
* Custo por uso e dependência do provedor: limite por tenant e
  funcionamento normal se o provedor cair.
* Auditoria de quem perguntou e quais consultas foram feitas, sem guardar
  o texto livre da pergunta.

## Alternativas consideradas

* (A) **Etapa 1:** IA externa que recebe só dados não pessoais (codinomes,
  números, datas, prazos, situações, valores); nomes de pessoas, empresas,
  compradoras, documentos e textos livres trocados por apelidos antes de
  sair; ligada e desligada por tenant.
* (B) **IA completa:** a IA recebe tudo o que a pessoa vê.
* (C) Manter só a resposta local, sem IA.

## Decisão

Alternativa escolhida: **(A) etapa 1**, porque já traz o ganho principal
(entender perguntas livres e juntar dados de várias consultas) sem que dado
pessoal ou nome sigiloso saia do servidor, e pode ser ligada só nos tenants
que aceitarem.

Regras:

1. **Módulo único de perguntas** com dois motores: o **local** (palavras-
   chave, sem IA, já existente) e o **externo** (IA). Sem chave do
   provedor, com o tenant desligado, acima do limite ou com o provedor
   fora do ar, responde o motor local, com aviso.
2. **Ligado por tenant, desligado por padrão.** Só o administrador do
   tenant liga, nas Configurações, com um texto explicando o que sai do
   servidor. Ligar e desligar gera auditoria.
3. **A IA só consulta por ferramentas de leitura** que chamam a camada de
   serviços com o acesso de quem pergunta: valem as mesmas permissões e o
   mesmo sigilo entre lados e compradoras. Nenhuma ferramenta escreve.
4. **Lista fechada de campos por ferramenta** (lista de permissão, nunca
   de bloqueio): só identificadores internos, codinome e número do
   processo, nomes de etapas, situações, datas, prazos, valores e
   contagens.
5. **Apelidos (pseudonimização):** nomes de pessoas, empresas,
   compradoras, documentos, tarefas e pedidos saem como apelidos
   ("[Pessoa 1]", "[Compradora 2]"). A tabela de apelidos fica só na
   memória do servidor, durante a pergunta; na resposta mostrada, os
   apelidos voltam a ser os nomes reais.
6. **Nunca saem:** conteúdo e trechos de documentos, mensagens, notas
   internas, observações e descrições livres, CPF, RG, e-mail, telefone,
   dados de cadastro de pessoas e empresas.
7. **A pergunta digitada** é enviada, mas CPF, CNPJ, e-mail e telefone
   que ela contiver são mascarados antes. A tela avisa para não digitar
   dados pessoais.
8. **Limites:** até 5 rodadas de consultas por pergunta, pergunta de até
   300 caracteres e limite diário de perguntas por tenant (configurável).
9. **Resposta com origem e aviso:** links para os processos citados e o
   aviso "gerada por IA; confira os dados".
10. **Auditoria** de cada pergunta: motor usado, modelo e nomes das
    consultas feitas, sem o texto da pergunta nem da resposta.
11. **Porta única de entrada:** a paleta de comandos (Ctrl K) continua
    instantânea, sem IA, para nomes e páginas; quando o texto parece uma
    pergunta, oferece no fim "Perguntar ao sistema: '…'", que abre a
    resposta. O bloco da tela principal continua como atalho.
12. **Provedor:** API da Anthropic (Claude), pelo SDK oficial, com a chave
    só no servidor (variável de ambiente). Modelo configurável.
13. **Antes de ligar para clientes em produção:** contrato de tratamento
    de dados com o provedor (sem uso para treinamento e retenção definida)
    e aviso aos tenants. A **etapa 2** (IA completa) exige novo ADR,
    contrato com retenção zero e revisão jurídica.

### Consequências

* Positiva: perguntas livres em português, juntando dados de vários
  processos, sem dado pessoal nem nome sigiloso fora do servidor.
* Positiva: a IA não amplia o acesso: só vê o que a pessoa vê, e só lê.
* Positiva: o sistema continua respondendo sem a IA (motor local).
* Negativa: a IA não lê o conteúdo de documentos nem mensagens; perguntas
  sobre o conteúdo continuam na busca de documentos.
* Negativa: custo por pergunta e dependência de um provedor externo;
  mitigados pelo limite diário e pelo motor local.
* Negativa (risco aceito): codinomes, valores, datas e a pergunta digitada
  saem do servidor para o provedor, fora do Brasil; por isso o recurso é
  desligado por padrão e ligado por tenant.

### Confirmação

* Testes automáticos: as ferramentas da IA não devolvem nomes reais
  (só apelidos), e os apelidos voltam aos nomes na resposta mostrada.
* Teste: sem chave ou com o tenant desligado, responde o motor local.
* Revisão: toda ferramenta nova da IA declara sua lista fechada de campos.
* Auditoria: eventos de pergunta com motor e consultas, sem texto.

## Prós e contras das alternativas

### (A) Etapa 1: só dados não pessoais, com apelidos, por tenant

* Prós: ganho real de entendimento; nada pessoal sai; liga só quem aceita;
  caminho natural para a etapa 2.
* Contras: não responde sobre o conteúdo de documentos; mais código
  (listas de campos e apelidos).

### (B) IA completa

* Prós: responde qualquer coisa que a pessoa veria, inclusive conteúdo.
* Contras: dados pessoais e sigilosos fora do país; exige contrato com
  retenção zero, revisão jurídica e aceite dos tenants antes de ligar.

### (C) Só a resposta local

* Prós: nada sai do servidor; custo zero.
* Contras: entende poucas formas de perguntar; não junta dados livremente.

## Mais informações

* ADR-0006 (segurança), ADR-0007 (dados pessoais), ADR-0013 (permissões),
  ADR-0022 (busca em documentos).
* Decisões menores "Pergunte ao sistema (V1)" e "MCP" em
  `docs/decisions/README.md`: as ferramentas da IA seguem as mesmas
  consultas do servidor MCP, com a lista fechada de campos.
* Revisitar quando houver contrato com retenção zero (etapa 2) ou pedido de
  provedor diferente.

### Adendo de 2026-12-01: etapa 1,5 (texto do teaser para propor o OnePager)

Decisão do responsável, escolhida entre: etapa 2 completa (conteúdo real e
dados pessoais, com contrato de retenção zero e revisão jurídica; continua
no backlog), só a etapa 1, e esta **etapa 1,5**, escolhida.

1. Além do que a etapa 1 permite, pode sair para o provedor de IA o
   **texto do material teaser** do processo (anônimo por natureza, com
   codinome), só para **propor as seções do material resumido** (OnePager
   teaser). O material completo nunca vai à IA.
2. Antes de sair, o texto passa pela **troca de nomes por apelidos**,
   reaproveitando o buscador de termos da anonimização (sem diferenciar
   maiúsculas e acentos) e os apelidos da regra 5: nomes reais das
   empresas do processo, das pessoas e das compradoras viram "[Empresa 1]",
   "[Pessoa 1]", "[Compradora 1]"; CPF, CNPJ, e-mail e telefone são
   mascarados (regra 7). Os apelidos voltam aos nomes reais só na resposta,
   e o nome da empresa vendedora continua trocado pelo codinome (regra do
   teaser).
3. **Confirmação explícita** de quem gera, com aviso do que será enviado;
   só com o tenant ligado (regra 2) e a chave configurada.
4. Entra no **mesmo limite diário** do tenant (regra 8) e gera
   **auditoria sem o texto** (regra 10): processo, material, modelo e
   motor usado.
5. A proposta é sempre revisada e editável antes de salvar; se a IA
   falhar, vale a proposta local (sem IA), com aviso.
6. A busca por assunto com IA continua no backlog (etapa 2).

Junto com o adendo: o **consumo da IA** passa a ser contado pelo próprio
sistema (tokens de cada chamada por tenant, sem conteúdo), com custo
estimado por tabela de preços em configuração (decisões menores, "Consumo
da IA", 2026-12-01).
