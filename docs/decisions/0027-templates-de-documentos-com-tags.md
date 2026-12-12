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

### Adendo de 2026-11-29: análise por contexto e campos livres

Com uma carta de intenções real, a proposta de tags achava poucas
variáveis: muitas não existem no cadastro (prazo de negociação, renovação,
validade da carta, multas, prazos da não-concorrência). Regras acrescentadas:

1. **Análise por contexto** (modo genérico e, no modo registro de base, para
   o que sobrar): valores em R$ e o extenso entre parênteses, percentuais e
   extenso, datas, prazos, CNPJ, CEP, e-mails, razões sociais, endereço,
   cidade e estado, apelidos definidos entre aspas, destinatários com
   e-mail, "Prezado(a)", blocos de assinatura e cláusulas de correção e
   condição. Cada achado vem com o trecho em volta e uma tag sugerida pelas
   palavras próximas; a revisão agrupa por assunto e permite usar a mesma
   tag em todas as ocorrências do mesmo valor.
2. **Troca por posição:** cada trecho confirmado é trocado onde está (o
   mesmo valor pode virar tags diferentes em lugares diferentes).
3. **Campos livres** (`{{livre.nome}}`): o que não existe no cadastro vira
   campo do template (nome, rótulo, exemplo achado no texto e tipo: texto,
   valor, percentual, data ou prazo), guardado com o modelo. Ao gerar, a
   tela pede os campos, pré-preenchidos com o exemplo; valor e percentual
   ganham também `{{livre.nomeExtenso}}`. A API aceita os campos ao gerar.
4. **Itens de lista por posição** (`{{signatariosVendedor.0.nome}}`,
   `{{parcelas.1.valor}}`) para assinaturas e parcelas escritas uma a uma.
5. **CPF nunca vira tag** (recusado também na confirmação) e o registro da
   plataforma de assinatura eletrônica (hash, IP, "assinou em") chega
   marcado como ignorado.

### Adendo de 2026-11-30: destino Oferta e importação da carta

A carta de intenções (LOI) é a forma típica de uma oferta. Regras:

1. **Termos da carta na oferta:** prazos de negociação, renovação,
   exclusividade, confidencialidade e validade (em números), data-alvo,
   prazo até o closing, não-concorrência (prazo, limite, multa e limite da
   multa), multa da exclusividade, prazos da retenção e do earn-out,
   apelidos das partes e testemunhas. Copiados para as condições quando a
   oferta é escolhida e disponíveis na API. Viram tags das condições (prazos
   também por extenso e no texto da carta, "90 (noventa) dias"); a análise
   sugere essas tags no lugar de campos livres.
2. **Destino "oferta" nos templates:** reaproveita o catálogo do negócio,
   mas com as condições, a compradora e as parcelas da oferta escolhida ao
   gerar, mais a identificação da oferta (`oferta.*`). Escolhido por ser o
   mais simples e coerente: um modelo de carta usa as mesmas tags da
   análise, e o mesmo modelo serve a qualquer oferta. "Gerar documento" na
   oferta grava no data room com a lista de acesso da oferta (sigilo entre
   compradoras) e liga o documento à oferta como arquivo dela.
3. **Importar oferta da carta:** DOCX (parágrafos) ou PDF (texto pelo
   leitor existente, sem conversão para Word). A análise preenche a oferta
   (compradora reconhecida por CNPJ ou razão social entre as do negócio;
   senão, a pessoa escolhe) e a pessoa confere no formulário. Ao salvar, a
   oferta é criada pelo serviço de sempre e a carta vai ao data room com o
   acesso da oferta, ligada a ela. Nada é gravado sem a confirmação.

### Adendo de 2026-11-30 (2): destinos como tipos, criação nas telas, PDF ou Word

1. **Destino = tipo do template**, numa lista única e extensível: Negócio,
   Oferta, Contrato, E-book teaser, OnePager teaser, E-book completo e
   OnePager completo. Cada tipo tem seu catálogo de tags; os materiais usam
   as do negócio (lado vendedor) e as do material, e o **teaser não tem as
   tags que revelam a vendedora** (recusadas na revisão, vazias ao gerar).
2. **Gerar documento em cada tela** lista só os templates do tipo dela
   (página do negócio, oferta, arquivos do contrato e nova versão do
   material).
3. **Criar template a partir das telas:** "Gravar também como template" no
   envio (data room, contrato, carta importada como oferta, PDF do
   material) e "Transformar em template" num documento já enviado abrem o
   fluxo de criação com o arquivo e o tipo preenchidos.
4. **Gerar em PDF ou em Word**, à escolha de quem gera: PDF grava só o PDF
   (sem edição); Word grava o Word para conferir no navegador e, depois,
   "Converter em PDF" cria uma nova versão em PDF (data room: nova versão do
   mesmo documento; contrato: novo arquivo). Sem servidor de edição, PDF e
   conversão ficam indisponíveis com explicação.
5. **Materiais (e-book e OnePager):** a versão é sempre PDF (Word gerado
   pelo template e convertido pelo servidor de edição). Escolha: com
   "Word", o Word fica **ligado à versão** (não há versão "em preparação"):
   editar no navegador gera o PDF de novo na mesma versão se ela está em
   revisão, ou numa nova versão se já foi aprovada. Sem servidor de edição,
   material a partir de template é indisponível.
6. **Editor nos arquivos do contrato:** salvar cria uma **nova versão** do
   arquivo (os arquivos do contrato já são versionados; nada é
   sobrescrito), com conferência de origem, deduplicação e auditoria.
7. **Converter em PDF** vale para qualquer Word do data room: nova versão
   com a mesma lista de acesso, só para quem pode criar nova versão, só
   versão disponível, sem duplicar a conversão.

### Adendo de 2026-12-02: CPF em template de contrato

A regra 5 do adendo de 2026-11-29 ("CPF nunca vira tag") passa a ter uma
exceção, decidida no adendo de 2026-12-02 ao ADR-0007: o destino Contrato
tem listas de representantes das partes com o campo `cpf`, preenchido só
para quem pode ver dado sensível, auditado e com o documento gerado de
acesso restrito. Em qualquer outro destino o CPF continua proibido.

### Adendo de 2026-12-12: CPF trocado pela tag; nenhum CPF real em template

Decidido no adendo de 2026-12-12 ao ADR-0007: a tag de CPF passa a valer nos
destinos Contrato, Negócio e Oferta (não nos materiais para as compradoras);
na revisão, todo CPF achado vem marcado para troca pela tag (ou para ser
apagado), e salvar fica bloqueado enquanto houver CPF ou RG no texto. A
geração segue as regras de antes: preenche só para quem vê dado sensível,
com auditoria e arquivo de acesso restrito a quem gerou.

### Adendo de 2026-12-12 (2): tag do documento de identidade

Decidido no adendo de 2026-12-12 (2) ao ADR-0007: o documento de identidade
(RG ou CNH: tipo, número, órgão, UF e frase pronta) vira tag nos mesmos
destinos e listas do CPF e com as mesmas proteções; a regra "RG nunca vira
tag" deixa de valer.
