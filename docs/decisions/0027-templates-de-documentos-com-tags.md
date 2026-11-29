---
status: aceito
date: 2026-11-29
decision-makers: Ricardo Gruber
scope: plataforma
---

# Templates de documentos: Word com tags, PDF convertido, tags propostas na revisão

## Contexto e problema

Os escritórios repetem os mesmos documentos (NDA, term sheet, procuração,
mandato, carta de honorários), trocando à mão os dados de cada processo ou
contrato. A aplicação deve guardar modelos enviados pelo tenant e gerar o
documento preenchido com os dados do registro. Como montar esses modelos
(inclusive a partir de um documento já preenchido ou de um PDF) e como
preenchê-los com segurança e fidelidade ao Word?

## Fatores de decisão

* Fidelidade ao Word (contratos com formatação complexa, listas de partes).
* Pouco trabalho para criar o modelo: aproveitar um documento já pronto.
* Nada gravado sem a conferência de quem envia.
* Mesmas permissões, auditoria e armazenamento dos documentos (ADR-0012,
  ADR-0013); documento gerado vai para o data room ou para o contrato.
* Edição do modelo no navegador (ADR-0026).

## Alternativas consideradas

1. Troca das tags pelos dados no Word:
   * (A) biblioteca docxtemplater (gratuita, trata tags quebradas pelo Word e
     repetições para listas);
   * (B) motor próprio sobre o Word, como o da anonimização.
2. PDF como template:
   * (A) converter o PDF em Word ao enviar, pelo servidor de edição
     (ADR-0026), e seguir como Word;
   * (B) PDF com campos de formulário preenchidos pelo nome;
   * (C) aceitar só Word.
3. Troca dos dados pelas tags ao enviar o modelo:
   * a partir de um registro de base (negócio ou contrato) escolhido;
   * genérica, por padrões (CNPJ, datas, valores), sem registro.
4. Destino do documento gerado: data room (negócio) ou arquivo do contrato,
   com auditoria, editável no navegador.

## Decisão

Escolhas: **1-A, 2-A, 3 com as duas opções à escolha de quem envia, 4
como proposto.**

Regras:

1. **Tags no formato `{{grupo.campo}}`** (ex.: `{{negocio.codinome}}`), com
   um catálogo fechado por destino: **Negócio** e **Contrato**. Listas
   (vendedoras, compradoras, contratantes) usam repetição
   (`{{#vendedoras}}…{{/vendedoras}}`). O catálogo completo fica na ajuda
   da tela de templates, com uma aba para cada destino.
2. **Preenchimento pela biblioteca docxtemplater**, no servidor, com os
   dados lidos pela camada de serviços com as permissões de quem gera.
3. **Modelos em Word (DOCX).** PDF enviado é **convertido em Word pelo
   servidor de edição** (ADR-0026) e a tela **avisa que a conversão não é
   perfeita e que o modelo deve ser revisado** antes de gravar. Sem
   servidor de edição configurado, PDF é recusado com explicação.
4. **Tags propostas, nunca aplicadas sozinhas:** ao enviar, quem envia
   escolhe entre (a) um **registro de base** (negócio ou contrato), cujos
   dados encontrados no texto viram tags propostas, ou (b) o modo
   **genérico**, que acha CNPJs, datas e valores e pede a tag de cada um.
   Uma tela de revisão lista cada ocorrência; só as confirmadas são
   trocadas, e o modelo é gravado depois da confirmação.
5. **Modelo editável no navegador** (ADR-0026); salvar substitui o arquivo
   do modelo, com auditoria.
6. **Gerar a partir do template** nas telas de Negócio e de Contrato: o
   documento gerado vira documento do data room (negócio) ou arquivo do
   contrato, com auditoria, e pode ser aberto no editor.
7. **Permissões:** cadastrar modelos com "Cadastros gerais"; gerar com a
   permissão de criar documentos no negócio ou de editar o contrato.

### Consequências

* Positiva: modelos reais do escritório, criados a partir de documentos
  prontos, com conferência.
* Positiva: listas de partes preenchidas sem copiar e colar.
* Negativa: conversão de PDF imperfeita (exige revisão) e depende do
  servidor de edição.
* Negativa: dependência nova (docxtemplater).

### Confirmação

* Testes: preenchimento de tags simples e de listas; proposta de tags a
  partir de um registro de base e no modo genérico; PDF recusado sem
  servidor de edição.
* Revisão: tags fora do catálogo apontadas antes de gravar.

## Prós e contras das alternativas

### 1-A docxtemplater

* Prós: robusto com tags quebradas em pedaços; listas e condições.
* Contras: dependência a mais.

### 1-B Motor próprio

* Prós: sem dependência.
* Contras: listas e repetições muito mais trabalhosas.

### 2-A PDF convertido em Word

* Prós: um formato só depois do envio; editável no navegador.
* Contras: conversão imperfeita; exige o servidor de edição.

### 2-B PDF com campos de formulário

* Prós: preenchimento exato nos campos.
* Contras: exige montar o formulário em outro programa.

### 2-C Só Word

* Prós: simples.
* Contras: quem só tem PDF precisa converter por conta própria.

## Mais informações

* ADR-0012 (arquivos), ADR-0013 (permissões), ADR-0026 (editor de DOCX).
* Substitui a funcionalidade simulada de templates (item 13 da V1).
