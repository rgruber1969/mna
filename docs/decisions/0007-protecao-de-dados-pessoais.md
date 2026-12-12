---
status: aceito
date: 2026-11-16
decision-makers: Ricardo Gruber
scope: plataforma
---

# Proteção de dados pessoais: classificação, criptografia por campo, logs sem dados pessoais e ambientes de teste anonimizados

## Contexto e problema

O baseline de segurança (ADR-0006) inclui a LGPD, mas não define como os
dados pessoais são tratados no banco, nos logs e nos ambientes de teste. Por
padrão, a stack protege apenas senhas (hash pelo Better Auth), o disco
(criptografia em repouso do Neon) e o tráfego (TLS); nome, e-mail, CPF e
outros dados pessoais ficam legíveis para quem acessa o banco ou seus
backups. Além disso, os branches de preview do Neon copiam o banco de
produção, levando dados pessoais reais para ambientes de teste. Que medidas
adotar como padrão da plataforma?

## Fatores de decisão

* Medidas de segurança adequadas ao risco (LGPD, art. 46)
* Minimização: coletar e expor só o necessário
* Não quebrar operação, busca e envio de e-mails
* Reduzir o impacto de vazamento de banco, backup ou logs
* Atender aos direitos do titular, inclusive exclusão
* Reaproveitável em qualquer projeto da plataforma

## Alternativas consideradas

* (a) Apenas as proteções padrão da stack (hash de senha, criptografia em
  repouso e em trânsito)
* (b) Proteção proporcional por classificação: inventário de dados,
  criptografia por campo para dados sensíveis, logs sem dados pessoais,
  ambientes de teste anonimizados e política de retenção e exclusão
* (c) Criptografia por campo de todos os dados pessoais

## Decisão

Alternativa escolhida: "(b) proteção proporcional por classificação",
porque aplica a técnica adequada a cada tipo de dado, reduz de fato o
impacto de vazamentos (onde o risco é maior: dados sensíveis, logs e cópias
de teste) e mantém o sistema operável.

Regras:

1. **Inventário e classificação.** Todo campo com dado pessoal é registrado
   num inventário do projeto, com finalidade, base legal, nível de
   classificação e prazo de retenção. Níveis de referência:
   * **Público:** pode ser exibido livremente (ex.: nome da empresa).
   * **Pessoal:** identifica uma pessoa e é necessário à operação (ex.:
     nome, e-mail de login, telefone). Legível no banco, acesso controlado
     pela camada de serviços.
   * **Sensível:** dano relevante se vazar (ex.: CPF, documentos de
     identidade, dados financeiros pessoais, dados pessoais sensíveis do
     art. 5º, II da LGPD). Criptografado por campo.
2. **Criptografia por campo para dados sensíveis.** A aplicação criptografa
   antes de gravar e descriptografa ao ler (algoritmo autenticado, ex.:
   AES-256-GCM), com chave em variável de ambiente, nunca no banco nem no
   repositório. Busca exata por campo criptografado via índice cego (HMAC
   com chave própria). Rotação de chave prevista.
3. **Logs e auditoria sem dados pessoais.** Registrar identificadores
   internos (ID do usuário, do registro), nunca e-mail, CPF, telefone,
   tokens ou conteúdo de documentos. Mascarar o que for indispensável
   (ex.: `r***@dominio.com`). Mensagens de erro enviadas a serviços externos
   também passam por esse filtro.
4. **Ambientes de teste sem dados reais.** Banco local e branches de
   preview usam dados fictícios (seed) ou dados anonimizados, nunca cópia
   pura de produção. A forma de anonimizar branches do Neon é definida na
   implementação.
5. **Retenção e exclusão.** Cada tipo de dado tem prazo de retenção no
   inventário. O pedido de exclusão do titular é atendido apagando ou, se
   houver obrigação de manter histórico (ex.: auditoria), anonimizando o
   registro.

### Consequências

* Positiva: vazamento do banco ou de backups não expõe dados sensíveis.
* Positiva: logs e ambientes de teste deixam de ser fonte de vazamento.
* Positiva: o inventário serve como registro das operações de tratamento
  exigido pela LGPD.
* Positiva: busca, ordenação e operação seguem normais para dados não
  sensíveis.
* Negativa: campos sensíveis não permitem busca parcial nem ordenação no
  banco.
* Negativa: gestão de chaves (guarda, backup, rotação) passa a ser crítica;
  perder a chave significa perder os dados criptografados.
* Negativa: esforço de manter o inventário atualizado e de gerar dados de
  teste realistas.

### Confirmação

* Inventário de dados pessoais presente no repositório e atualizado no mesmo
  commit que cria ou altera campos pessoais.
* Testes verificando que campos sensíveis são gravados criptografados.
* Revisão (e, futuramente, regra automatizada) proibindo dados pessoais em
  chamadas de log.
* Nenhum branch de preview ou banco local criado a partir de cópia pura de
  produção.

## Prós e contras das alternativas

### (a) Apenas o padrão da stack

* Prós: nenhum esforço adicional.
* Contras: dados pessoais legíveis para qualquer acesso ao banco, backups e
  logs; previews com dados reais; proteção insuficiente para dados
  confidenciais.

### (b) Proteção proporcional por classificação (escolhida)

* Prós: proporcional ao risco; protege os pontos de maior exposição; mantém
  a operação; atende à LGPD.
* Contras: gestão de chaves; inventário a manter; limites de busca em
  campos sensíveis.

### (c) Criptografia de todos os dados pessoais

* Prós: máxima proteção no banco.
* Contras: quebra busca e ordenação por nome e e-mail; complica envio de
  e-mails e integrações; custo de desempenho e manutenção desproporcional.

## Mais informações

* Relacionado: ADR-0003 (Neon, branches de preview), ADR-0005 (Better Auth,
  hash de senhas), ADR-0006 (baseline de segurança).
* LGPD: Lei nº 13.709/2018, arts. 5º (definições), 6º (princípios),
  13 (pseudonimização em estudos), 18 (direitos do titular), 37
  (registro das operações) e 46 (medidas de segurança).
* Pendente: decisão sobre armazenamento de arquivos, que deve seguir as
  mesmas regras para documentos com dados pessoais.

### Adendo de 2026-12-02: CPF em documento gerado de template de contrato

**Contexto.** O ADR-0027 proibia CPF em tags de template (regra 5 do adendo
de 2026-11-29). Contratos reais (compra e venda, procuração) exigem a
qualificação das partes com CPF, então a proibição total impedia o uso do
recurso nesses documentos. O CPF continua sensível (criptografado por campo,
nunca em log); a decisão trata só de onde ele pode aparecer em um arquivo
gerado.

**Alternativas apresentadas ao responsável:**

* (A) **Tag de CPF restrita (escolhida):** CPF só em templates de destino
  Contrato, só para quem pode ver dados sensíveis, auditado e com o
  documento gerado de acesso restrito.
  * Prós: atende ao uso real; cada passo de risco tem um controle
    (permissão, auditoria, acesso restrito); sem permissão o documento sai
    sem o dado.
  * Contras: o arquivo gerado contém dado sensível legível, fora da
    criptografia por campo; exige disciplina de quem gera e guarda.
* (B) **CPF digitado ao gerar (campo livre):** descartada. O CPF seria
  redigitado a cada geração, com risco de erro e sem usar o cadastro; o
  valor passaria pela tela e por campos livres sem os controles acima.
* (C) **Manter CPF fora dos modelos:** descartada. Mais segura, mas inviável
  para os contratos que o produto quer gerar.

**Regras (opção A):**

1. A tag de CPF (`cpf` nas listas de representantes das partes do contrato,
   também por posição, ex.: `{{representantesContratantes.0.cpf}}`) existe
   **só no catálogo do destino Contrato**. Template de outro destino que a
   contenha é recusado ao cadastrar ou ao trocar o destino; o
   reconhecimento automático de tags ao subir um modelo **nunca propõe**
   tag de CPF fora de Contrato (o CPF achado no texto segue marcado como
   ignorado, e a troca de um CPF por tag em outro destino segue recusada).
2. O CPF só é preenchido para quem pode ver dado sensível (a mesma permissão
   de revelar dados sensíveis do cadastro: "Empresas e pessoas × editar", ou
   administrador). Sem ela o campo fica **em branco** e a tela avisa antes
   de gerar.
3. Cada geração que preenche CPF grava auditoria "dados sensíveis vistos" de
   cada pessoa envolvida (origem "template"), **sem o valor**.
4. O documento gerado com CPF fica com **acesso restrito a quem o gerou**:
   não herda o acesso amplo do contrato, e as versões criadas a partir dele
   (edição no navegador, conversão em PDF) herdam a restrição.
5. O CPF segue criptografado por campo no banco e nunca vai para log,
   auditoria ou mensagem de erro; ele só é decifrado no momento de gerar.

**Consequência aceita:** o arquivo gerado (Word ou PDF) tem o CPF em texto
legível; protegê-lo depois de baixado passa a ser responsabilidade de quem
baixou. Ampliar o acesso do documento restrito a outras pessoas não existe
na versão atual.

### Adendo de 2026-12-12: CPF como tag nos destinos Contrato, Negócio e Oferta; nenhum CPF real guardado em template

**Contexto.** No teste do cadastro de template (2026-12-12), o CPF achado no
arquivo original era sempre "ignorado" pela revisão (regra 1 do adendo de
2026-12-02): ninguém conseguia trocá-lo pela tag, e **os CPFs reais do
documento de origem ficavam gravados dentro do template**, visíveis a todos
que veem os templates.

**Alternativas apresentadas ao responsável:**

* (A) **Trocar o CPF pela tag na revisão (escolhida, ampliada pelo
  responsável):** o CPF achado vira tag de CPF; o preenchimento continua com
  as regras 2 a 5 do adendo de 2026-12-02.
  * Prós: nenhum CPF real fica no modelo; o controle continua na geração.
  * Contras: mais destinos com documento gerado contendo dado sensível.
* (B) **Manter a regra e impedir salvar com CPF no texto:** descartada; nada
  fica guardado, mas obriga a editar o Word fora do sistema.
* (C) **Deixar como estava:** descartada; o CPF real fica no modelo.

Detalhes escolhidos: (1) a tag de CPF vale nos destinos **Contrato, Negócio
e Oferta**; os **materiais para as compradoras** (teaser, OnePager e e-book)
continuam sem tag de CPF; (2) CPF esquecido: **sugere e bloqueia**.

**Regras (substituem a regra 1 do adendo de 2026-12-02; as regras 2 a 5
continuam e passam a valer nos três destinos):**

1. Os catálogos de Contrato, Negócio e Oferta têm o campo `cpf` nas listas
   de pessoas (representantes, sócios, signatários). Os destinos de
   materiais recusam template com tag de CPF, como antes.
2. Todo CPF achado no arquivo entra na revisão **marcado para troca**. Se a
   revisão reconhece a pessoa (registro de base), propõe a tag dela; se não,
   a pessoa escolhe a tag de CPF certa ou "apagar o CPF". Nos materiais só
   existe "apagar o CPF".
3. **Salvar fica bloqueado** enquanto houver CPF no texto do template: nenhum
   CPF real é guardado em modelo, em nenhum destino. O mesmo vale para o RG
   (só "apagar", porque RG nunca vira tag).
4. O reconhecimento compara CPFs sem mostrar nem registrar o valor; só quem
   pode ver dado sensível vê o CPF do cadastro.

### Adendo de 2026-12-12 (2): tag do documento de identidade (RG ou CNH)

**Contexto.** O cadastro de pessoa passou a ter "documento de identidade" com
tipo RG ou CNH (decisão menor de 2026-12-12). Contratos podem exigir a
qualificação "portador do RG nº … SSP/RJ" ou "da CNH nº … Detran/RJ".

**Alternativas apresentadas ao responsável:**

* (A) **Tag do documento de identidade, com as mesmas proteções do CPF
  (escolhida).**
  * Prós: atende contratos que exigem o documento; nenhum número real fica
    no template.
  * Contras: mais um dado sensível legível no arquivo gerado.
* (B) **Só o CPF como tag** (como estava): descartada por ora; quem
  precisasse do documento digitaria na mão no arquivo gerado.

**Regras:** valem as regras do CPF (adendos de 2026-12-02 e 2026-12-12), com
"documento de identidade" no lugar de "CPF":

1. Destinos Contrato, Negócio e Oferta, nas mesmas listas de pessoas que têm
   `cpf`; nunca nos materiais para as compradoras.
2. Campos: tipo (RG ou CNH), número, órgão emissor, UF e uma frase pronta
   (ex.: "RG nº 12.345.678-9 SSP/RJ").
3. O número só é preenchido para quem pode ver dado sensível; sem a
   permissão, número e frase saem em branco. Cada geração que preenche audita
   "dados sensíveis vistos" de cada pessoa, sem o valor, e o arquivo gerado
   fica restrito a quem o gerou (o mesmo controle do CPF).
4. Na revisão do template, o número de RG ou CNH achado pode virar a tag do
   número (ou ser apagado); salvar continua bloqueado enquanto sobrar número
   real no texto.
5. O cônjuge continua só com RG e sem tag.
