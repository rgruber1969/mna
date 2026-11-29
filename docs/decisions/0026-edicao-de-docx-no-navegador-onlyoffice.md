---
status: aceito
date: 2026-11-29
decision-makers: Ricardo Gruber
scope: plataforma
---

# Edição de documentos Word no navegador: OnlyOffice Docs em servidor próprio

## Contexto e problema

Minutas e modelos em Word (DOCX) hoje precisam ser baixados, editados no
computador e enviados de volta como nova versão. Como editar o DOCX dentro
da aplicação, sem perder a formatação dos contratos e sem mandar os
documentos para serviços de terceiros?

## Fatores de decisão

* Fidelidade ao Word (contratos com formatação complexa).
* Documentos não saem para serviços de terceiros (ADR-0007).
* Mesmas permissões, versões e auditoria do data room.
* A hospedagem da aplicação (funções sem servidor) não roda um editor de
  documentos: o editor precisa de servidor próprio.

## Alternativas consideradas

* (A) **OnlyOffice Docs** (edição gratuita) em servidor próprio (Docker).
* (B) **Collabora Online** (versão de desenvolvimento gratuita).
* (C) Editor leve na própria página, convertendo o DOCX em texto editável.

## Decisão

Alternativa escolhida: **(A) OnlyOffice Docs**, porque é o mais fiel ao
Word e tem integração documentada com autorização por token assinado.

Regras:

1. **Módulo único de edição** com uma implementação (OnlyOffice); telas e
   serviços só falam com o módulo.
2. **Servidor de edição próprio** (contêiner Docker): no ambiente local,
   no docker compose; em produção, servidor dedicado na mesma região dos
   dados. Endereço e segredo por variáveis de ambiente
   (EDITOR_DOCX_URL, EDITOR_DOCX_SEGREDO); sem elas, a edição fica
   desligada (o botão não aparece).
3. **Toda troca entre aplicação e editor é assinada** com o segredo
   (token JWT): a configuração do editor, o link do arquivo e o aviso de
   salvamento. Aviso sem assinatura válida é recusado.
4. **Link do arquivo temporário e assinado**, gerado pela aplicação só
   para quem pode editar o documento naquele processo.
5. **Salvar cria nova versão** no data room (nunca sobrescreve), com o
   antivírus e a lista de acesso da versão anterior, e auditoria.
6. **Quem pode:** quem tem "Documentos × editar" na etapa do documento;
   só arquivos DOCX já disponíveis (antivírus).
7. **Edição gratuita do OnlyOffice** tem limite de edições simultâneas;
   acima disso, licença paga (decisão na hora de ir para produção).

### Consequências

* Positiva: edição fiel ao Word sem sair da aplicação; documento não vai
  para terceiros.
* Negativa: servidor a mais para manter (cerca de 4 GB de memória) e custo
  mensal em produção.
* Negativa: limite de edições simultâneas na edição gratuita.

### Confirmação

* Testes: aviso de salvamento sem token válido é recusado; salvar cria
  nova versão com a mesma lista de acesso.
* Revisão: nenhum outro ponto chama o servidor de edição.

## Prós e contras das alternativas

### (A) OnlyOffice Docs

* Prós: o mais parecido com o Word; integração documentada; token assinado.
* Contras: servidor pesado; limite de simultâneos na edição gratuita.

### (B) Collabora Online

* Prós: código aberto, baseado no LibreOffice.
* Contras: menos parecido com o Word; produção exige assinatura.

### (C) Editor leve na página

* Prós: barato, sem servidor.
* Contras: perde a formatação dos modelos; não serve para contratos.

## Mais informações

* ADR-0012 (arquivos), ADR-0016 (antivírus), ADR-0013 (permissões).
