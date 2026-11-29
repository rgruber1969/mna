---
status: aceito
date: 2026-11-29
decision-makers: Ricardo Gruber
scope: plataforma
---

# Assinatura eletrônica: módulo único por plataforma, começando pela ZapSign

## Contexto e problema

Contratos e documentos dos processos precisam ser assinados pelas partes.
Hoje isso acontece fora da aplicação: o arquivo é baixado, enviado a uma
plataforma de assinatura e a versão assinada volta à mão. Como integrar a
assinatura eletrônica, com custo zero na demonstração e sem amarrar a
aplicação a uma única plataforma?

## Fatores de decisão

* Custo zero para demonstrar, sem cartão nem plano.
* API simples e documentada, de empresa brasileira (suporte e validade
  jurídica no Brasil quando em produção).
* Trocar de plataforma depois sem mudar telas nem regras.
* Credenciais de cada tenant protegidas (ADR-0017) e nunca mostradas.
* Nenhum dado além do necessário enviado à plataforma (ADR-0007).

## Alternativas consideradas

* (A) **ZapSign:** ambiente de teste gratuito, sem plano; API REST com
  token; a produção exige plano com API.
* (B) **Autentique:** plano gratuito (10 a 20 documentos por mês, conforme
  a fonte) com validade jurídica; API GraphQL.
* (C) **Clicksign:** ambiente de teste gratuito; sem plano gratuito
  permanente (teste de 14 a 15 dias).
* (D) **D4Sign:** ambiente de teste; 30 dias de teste; plano a partir de
  R$ 39,90 por mês (20 documentos).

## Decisão

Alternativa escolhida: **(A) ZapSign**, dentro de um **módulo único de
assinatura**, porque o ambiente de teste é gratuito e sem plano, a API é a
mais simples, e o módulo permite acrescentar outras plataformas depois.

Regras:

1. **Módulo único de assinatura** com uma implementação por plataforma
   (como e-mail e arquivos, ADR-0012 e ADR-0014). A primeira é a ZapSign.
   Telas e serviços só falam com o módulo.
2. **Configuração por tenant**, em Configurações → Assinatura eletrônica,
   só para administradores: plataforma, ambiente (**teste** ou
   **produção**) e token de acesso.
3. **Token criptografado com a chave do tenant** (ADR-0017). Depois de
   salvo, nunca é mostrado; a tela só diz "configurado" e permite trocar
   ou testar a conexão.
4. **Ambiente de teste sem validade jurídica**, sempre com aviso visível
   na tela de envio e no acompanhamento. Produção exige plano contratado
   pelo tenant com a plataforma.
5. **Envio a partir do data room:** só versões em PDF já liberadas pelo
   antivírus (ADR-0016), por quem pode editar documentos no processo.
   Signatários informados na hora (nome e e-mail); a plataforma envia o
   convite por e-mail.
6. **Só o necessário sai:** o arquivo, o nome do documento e nome e
   e-mail dos signatários. Nada de outros dados do processo.
7. **Situação por consulta:** a aplicação guarda o identificador do
   documento na plataforma e atualiza a situação consultando a API (botão
   e aviso automático). O aviso automático da plataforma (webhook) só serve
   de gatilho: a aplicação nunca confia no conteúdo do aviso, sempre
   consulta a API com o token do tenant.
8. **Arquivo assinado** baixado da plataforma pela aplicação, sob pedido,
   com auditoria (o link da plataforma expira em minutos).
9. **Auditoria** de configuração, envio, atualização, cancelamento e
   download, sem o token e sem o conteúdo.

### Consequências

* Positiva: assinatura sem sair da aplicação, com custo zero para
  demonstrar.
* Positiva: outra plataforma entra como nova implementação do módulo.
* Negativa: em produção, o tenant precisa contratar plano com API.
* Negativa (risco aceito): nome e e-mail dos signatários e o arquivo vão
  para a plataforma, que guarda o documento assinado; registrado no
  inventário de dados pessoais.

### Confirmação

* Testes automáticos com a plataforma simulada (sem rede): envio,
  atualização da situação, token nunca devolvido pela configuração.
* Revisão: nenhuma tela ou serviço fora do módulo chama a API da
  plataforma.
* Auditoria dos eventos de assinatura sem token nem conteúdo.

## Prós e contras das alternativas

### (A) ZapSign

* Prós: teste gratuito sem plano; REST simples com token; brasileira;
  aviso automático (webhook) configurável.
* Contras: produção só com plano com API; aviso automático sem assinatura
  criptográfica (por isso a regra 7).

### (B) Autentique

* Prós: plano gratuito com validade jurídica.
* Contras: API GraphQL, mais trabalho; cota gratuita pequena e incerta.

### (C) Clicksign

* Prós: plataforma conhecida; ambiente de teste gratuito.
* Contras: sem plano gratuito permanente.

### (D) D4Sign

* Prós: plano de entrada barato.
* Contras: teste por tempo limitado; custo depois de 30 dias.

## Mais informações

* ADR-0007 (dados pessoais), ADR-0012 (arquivos), ADR-0014 (e-mail),
  ADR-0016 (antivírus), ADR-0017 (chaves).
* Documentação da plataforma: docs.zapsign.com.br.
* Revisitar quando um tenant pedir outra plataforma ou assinatura com
  certificado digital ICP-Brasil.
