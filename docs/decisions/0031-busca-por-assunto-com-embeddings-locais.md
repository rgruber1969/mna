---
status: aceito
date: 2026-12-03
decision-makers: Ricardo Gruber
scope: plataforma
---

# Busca por assunto nos documentos com embeddings calculados no servidor

## Contexto e problema

A busca nos documentos (ADR-0022) acha a palavra exata, com plural e
acentos do português. Quem procura "cláusula de não concorrência" não acha o
documento que diz "a vendedora se obriga a não atuar no mesmo ramo". Como
buscar pelo assunto sem mandar o conteúdo dos documentos para fora?

## Fatores de decisão

* Nenhum texto de documento sai da aplicação (LGPD, sigilo de M&A).
* Sem custo por busca e sem novo fornecedor.
* Respeitar sempre as versões visíveis à pessoa (ADR-0022).
* Funcionar no Postgres local e no de produção.

## Alternativas consideradas

* A. Embeddings calculados no servidor por modelo pequeno e índice
  vetorial no Postgres (pgvector).
* B. A busca atual traz candidatos e o Claude escolhe e explica os
  melhores.
* C. Serviço pago de embeddings (ex.: Voyage AI) com pgvector.

## Decisão

Alternativa escolhida: "A. Embeddings calculados no servidor", porque
nenhum texto sai da aplicação, não usa a chave da IA nem custa por busca e
pode ir para clientes sem contrato novo.

Regras:

1. Um modelo multilíngue pequeno roda no próprio servidor (Transformers.js,
   ONNX, sem GPU) e transforma trechos do texto extraído de cada versão
   (o mesmo do ADR-0022 e do OCR do ADR-0029) em vetores ("impressão digital
   de significado").
2. O cálculo roda em segundo plano (Inngest, ADR-0015), uma vez por versão,
   só com identificadores no evento; versões antigas entram por tarefa
   periódica.
3. Os vetores ficam no banco, com `tenant_id` e RLS, na extensão pgvector
   (imagem `pgvector/pgvector` no Docker local; extensão nativa no Neon).
4. A busca por assunto compara o vetor da pergunta com os dos trechos e só
   devolve versões visíveis à pessoa (mesmas regras do data room e do
   ADR-0022), mostrando o trecho encontrado.
5. A busca por palavra continua; a tela oferece "por palavra" e "por
   assunto", e pode combinar os dois resultados.
6. O modelo é baixado uma vez para uma pasta de cache do servidor, com
   versão fixada.

### Consequências

* Positiva: acha pelo sentido, sem dado saindo e sem custo por busca.
* Positiva: base pronta para perguntas sobre documentos com IA no futuro
  (etapa 2), se decidido.
* Negativa: qualidade um pouco menor que a de serviços pagos; consumo de
  CPU e memória no servidor ao calcular.
* Negativa: troca da imagem do Postgres local e extensão nova no banco.

### Confirmação

Teste de que a busca por assunto acha um documento sem a palavra exata,
teste de RLS na tabela de vetores e teste de que versões não visíveis não
aparecem.

## Prós e contras das alternativas

### A. Embeddings no servidor

* Prós: nada sai; sem custo por busca; vale já para clientes.
* Contras: pgvector no Postgres local; qualidade um pouco menor.

### B. Claude escolhe entre os resultados

* Prós: rápido de fazer, boa resposta.
* Contras: trechos com dados pessoais vão ao provedor; custo por busca;
  depende do contrato da etapa 2.

### C. Serviço pago de embeddings

* Prós: melhor qualidade.
* Contras: outro fornecedor, outra chave e outro contrato LGPD; o texto
  sai.

## Mais informações

* ADR-0022 (busca por conteúdo), ADR-0029 (OCR), ADR-0015 (tarefas em
  segundo plano), ADR-0003 (banco).
* Revisitar se a qualidade não bastar (trocar o modelo, mantendo o índice).
* **Adendo de 2026-12-08 (troca do modelo):** o modelo passou do
  multilingual-e5-small (384 dimensões) para o **multilingual-e5-base**
  (768 dimensões, quantizado, revisão fixada), escolha do responsável. Numa
  amostra pequena, o small acertou 4 de 6 perguntas e o base, 6 de 6.
  Continua local, sem custo de IA por uso; o base ocupa mais disco
  (~280 MB quantizado) e memória e é mais lento para indexar. A coluna de
  vetores virou `vector(768)`: os vetores antigos foram apagados e são
  recalculados pela tarefa periódica ou por `pnpm documentos:indexar`. O
  corte de similaridade foi recalibrado (0,80, com folga de 0,01 do melhor
  resultado) e deve ser revisto com casos reais.
