---
status: aceito
date: 2026-12-03
decision-makers: Ricardo Gruber
scope: plataforma
---

# Leitura por IA no cadastro por documento, com identificadores pessoais mascarados

## Contexto e problema

O cadastro por documento (ADR-0021) lê o texto de contratos sociais e
documentos de identidade sem IA: acha CNPJ e CPF, consulta a base pública e
propõe os campos para conferência. Nomes, cargos e participações em textos
livres ficam mal lidos. A IA externa da etapa 1 (ADR-0023) só recebe dados
não pessoais e apelidos, e esses documentos são cheios de dados pessoais.
Como usar a IA nessa leitura sem mandar mais dado pessoal do que o
necessário ao provedor?

## Fatores de decisão

* LGPD: minimizar o dado pessoal que sai da aplicação (ADR-0006, ADR-0007).
* Ganho real na leitura de nomes, cargos e participações.
* Uso com clientes só depois de contrato de tratamento de dados com o
  provedor e revisão jurídica (ADR-0023, regra 13).
* Sempre com conferência humana antes de gravar (ADR-0021).

## Alternativas consideradas

* A. IA com identificadores pessoais mascarados antes do envio.
* B. IA lê o documento inteiro, sem máscara.
* C. Esperar o contrato de retenção zero e a revisão jurídica, sem
  implementar agora.

## Decisão

Alternativa escolhida: "A. IA com identificadores pessoais mascarados",
porque melhora a leitura e reduz o dado pessoal enviado ao que a IA precisa
para entender o documento (nomes, cargos, participações), deixando a
liberação para uso real presa ao contrato.

Regras:

1. Antes do envio, a aplicação acha localmente CPF, RG, CNH, passaporte,
   título de eleitor, e-mail, telefone, endereço com número e dados
   bancários, e troca cada um por um marcador (`[CPF_1]`, `[RG_1]` etc.).
   CNPJ de empresa não é mascarado (dado público de pessoa jurídica).
2. A tabela marcador → valor fica só na memória do servidor durante o
   pedido; na volta, os marcadores da resposta são trocados pelos valores
   originais. Nada da tabela é gravado ou registrado em log.
3. A IA recebe só texto (o mesmo extraído pelo cadastro ou pelo OCR do
   ADR-0029), nunca a imagem nem o arquivo.
4. A resposta é uma proposta: volta para a mesma tela de conferência do
   ADR-0021, campo a campo, e nada é gravado sem a confirmação de quem
   cadastra. Se a IA falhar, fica a leitura local, com aviso.
5. Liga por tenant, em duas chaves: a administração da plataforma marca no
   console "contrato de tratamento de dados com o provedor assinado" para
   o tenant (padrão: desligado), e só então o administrador do tenant pode
   ligar a leitura por IA em Configurações. Ambiente local e de
   demonstração podem ligar só com dados fictícios.
6. A tela tem ajuda que explica o que é enviado (texto com identificadores
   mascarados; nomes, cargos e participações vão) e a alternativa de
   esperar o contrato (C), que é o estado enquanto a chave do console
   estiver desligada.
7. Cada leitura conta no limite diário e no consumo da IA do tenant e gera
   evento de auditoria sem o texto (tipo de documento, páginas, tokens).
8. Os pedidos ao provedor seguem as regras do ADR-0023 (chave só no
   servidor, sem treino, sem texto em logs).

### Consequências

* Positiva: leitura bem melhor de nomes, cargos e participações; os
  identificadores mais sensíveis não saem da aplicação.
* Positiva: a liberação para clientes fica explícita e auditável no console.
* Negativa: nomes de pessoas ainda saem para o provedor (risco aceito pelo
  responsável, condicionado ao contrato).
* Negativa: a máscara depende de padrões; um identificador escrito de forma
  incomum pode passar sem máscara (mitigado pelos testes e pelo contrato).

### Confirmação

Testes da máscara (cada tipo de identificador vira marcador e volta igual;
nenhum valor original no texto enviado), teste de que sem a chave do
console o serviço recusa, e revisão de que a tabela de marcadores não é
gravada nem registrada em log.

## Prós e contras das alternativas

### A. Identificadores mascarados

* Prós: menos dado pessoal enviado; mesma qualidade para nomes e cargos.
* Contras: nomes ainda saem; código da máscara a manter.

### B. Documento inteiro

* Prós: melhor leitura e menos código.
* Contras: CPF, RG e dados de cônjuge saem da aplicação; risco LGPD maior.

### C. Esperar o contrato

* Prós: nenhum dado pessoal sai.
* Contras: sem ganho até o contrato; é o estado padrão enquanto a chave do
  console estiver desligada.

## Mais informações

* ADR-0021 (leitura de documentos), ADR-0023 (IA externa, etapa 1),
  ADR-0029 (OCR), ADR-0007 (dados pessoais).
* Revisitar quando houver contrato de retenção zero com o provedor ou
  provedor de IA hospedado no Brasil.

### Adendo de 2026-12-12: imagem do documento de identidade lida pela IA (opcional)

**Contexto.** Com a leitura local de documentos de identidade (RG, CNH,
passaporte e visto), o OCR local (ADR-0029) falha em fotos e scans comuns
(fundo colorido, reflexo, duas faces lado a lado), e a IA da regra 3 só
recebe o texto já lido. Numa imagem não há como tapar CPF, RG e foto antes
do envio.

**Alternativas apresentadas ao responsável:**

* (A) **Só melhorar o OCR local** (contraste, ampliação, faces separadas,
  segunda tentativa na zona de leitura por máquina do passaporte).
  * Prós: nada sai do servidor; custo zero. Contras: não chega perto da IA
    em foto ruim.
* (B) **Botão "Ler a imagem com IA" para documentos de identidade.**
  * Prós: leitura muito melhor. Contras: dado sensível e foto saem do país,
    sem máscara; custo por leitura.
* (C) **As duas (escolhida):** (A) para todos; (B) como opção do escritório.

**Regras (exceção à regra 3, só para esta opção):**

1. A imagem inteira (ou a página do PDF) vai ao provedor apenas quando a
   pessoa clica em "Ler a imagem com IA" e confirma um aviso explícito: a
   imagem vai com CPF, RG, foto e demais dados visíveis, para fora do Brasil.
2. Chave própria por tenant ("Leitura de imagem por IA"), desligada por
   padrão, separada da leitura por IA de texto; só o administrador do tenant
   liga, e só depois do contrato com o provedor marcado no console (regra 5);
   desmarcar o contrato desliga as duas.
3. Só no cadastro por documento, só imagem (PNG, JPG, WebP) ou PDF de até 2
   páginas, e só para extrair dados de pessoas (nome, documento, nascimento,
   nacionalidade, filiação não); a resposta é proposta e passa pela mesma
   conferência; nada é gravado sem confirmar.
4. Nada da imagem nem da resposta vai para log; a auditoria registra a
   leitura (quem, quando, tipo de arquivo, páginas), sem conteúdo; o uso
   conta no limite diário e no consumo de IA do tenant.
5. A leitura local (OCR) continua sendo sempre a primeira e a padrão.
