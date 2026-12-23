# MNA: domínio

Fonte da verdade das entidades e do processo do MNA. Origem: respostas do
questionário (`perguntas-mna.md`) e decisões de 2026-11-16. Regras de
acesso em `perfis-e-permissoes.md`; dados pessoais em `dados-pessoais.md`.

## Visão geral

O MNA controla todas as fases de um processo de M&A, inicialmente
**aquisições** e com foco no **sell side**.

* **Contratante típico (tenant):** escritório de advocacia do lado vendedor.
  Usuários: advogados do escritório, empresa vendedora e advisors.
* **Lado comprador também participa:** representantes, advisors e advogados
  da compradora interagem principalmente em pendências, consulta de status e
  data room.
* **Advisor também pode ser contratante**, sobretudo para valuation e
  montagem de e-book para a empresa vendedora.
* **Qualquer lado pode ser contratante** (decidido em 2026-11-18): a versão 1
  é construída com foco no lado vendedor, mas o tenant pode ser do lado
  comprador (ex.: compradora, seu advisor ou escritório). Nada no modelo
  supõe que o tenant é do lado vendedor: os administradores do tenant, de
  qualquer lado, definem os poderes de cada usuário.
* **Tenant piloto:** BT (Bastos Tigre, escritório de advocacia, Rio de
  Janeiro).

## Entidades

### Tenant

Empresa contratante da plataforma. Cadastrado e administrado **somente pela
RGRUBER** no console (`admin.<domínio>`); acessado pelo seu subdomínio
(`<slug>.<domínio>`). Tem administradores próprios, identidade visual
(white label) e configurações gerais. Detalhes técnicos: ADR-0009 a 0011.

### Empresa

Pessoa jurídica (CNPJ) cadastrada no tenant. Num deal, assume um ou mais
**papéis**, inclusive simultâneos (ex.: o escritório que atua no jurídico
geral do comprador e também faz a diligência jurídica do comprador):

* Vendedora; Compradora
* Advisor da vendedora; Advisor da compradora
* Escritório de advocacia da vendedora; Escritório de advocacia da
  compradora
* Contabilidade da vendedora; Contabilidade da compradora
* Auditora da vendedora; Auditora da compradora (contábil, fiscal,
  jurídica, trabalhista, societária etc.)
* Investidores e sócios da compradora; Sócios da vendedora

A lista de papéis deve ser um cadastro extensível.

Regras do cadastro (questionário `perguntas-empresas-pessoas.md`, 2026-11-18):

* **Campos:** CNPJ, razão social, nome fantasia, endereço completo,
  atividade principal (CNAE), site, telefone e e-mail gerais, observações.
  **Empresa estrangeira:** país + identificador do país de origem, sem CNPJ.
  Faturamento e dados financeiros ficam no valuation, não no cadastro.
* **Preenchimento automático:** ao digitar o CNPJ, busca na base pública
  da Receita (razão social, endereço, CNAE e quadro de sócios); os sócios
  aparecem como sugestão de pessoas, confirmadas uma a uma. Ao digitar o
  CEP, o endereço é preenchido (empresas e pessoas).
* **Grupo econômico:** cadastro simples de grupos (nome e **logo**); cada
  empresa pode pertencer a um grupo, sem hierarquia na V1. **Um deal pode
  estar associado a uma empresa, ao grupo inteiro ou a algumas empresas do
  grupo** (campo "Objeto" do deal, abaixo).
* **Logo da empresa** (decidido em 2026-11-19): no cadastro da empresa, não
  no deal; o grupo econômico também tem logo (ex.: RGBsys e HTEC, sem logo
  próprio, vendidas juntas usam o logo do Grupo RGBtec).
* **Empresa sócia de outra empresa** (decidido em 2026-11-19): vínculo
  próprio entre empresas ("participação"), com percentual e qualificação
  opcionais, visível nas duas (sócias de uma; empresas em que a outra
  participa). No quadro de sócios da Receita, sócio pessoa jurídica é
  cadastrado "como empresa e sócia": o CNPJ da matriz é montado a partir
  do início informado e os dados vêm da consulta pública; se a empresa já
  existir, só a participação é criada. Vale também no cadastro a partir de
  documento.
* **Quadro de sócios × vínculo:** quem é sócio na Receita vira vínculo
  "Sócio" (a qualificação vai para o cargo); quem é só administrador vira
  vínculo "Administrador". O botão mostra a qualificação da Receita
  ("Cadastrar pessoa como Sócio-Administrador"). A base pública é mensal:
  a tela mostra a data da base quando o serviço a informa, e quem saiu da
  sociedade em bases anteriores fica de fora. Pessoa já cadastrada com o
  mesmo nome (e CPF compatível com os dígitos que a Receita mostra) é
  reaproveitada: só o vínculo é criado (2026-11-19).
* **Anexos e cadastro a partir de documento** (item 34, ADR-0021):
  documentos da empresa e da pessoa anexados ao cadastro, criptografados;
  um PDF pode ser lido para propor empresas, sócios e vínculos. A leitura
  local também propõe a pessoa sem depender de CPF: documento de identidade
  (RG, CNH e passaporte ou visto pela zona de leitura por máquina, com
  número, órgão, UF, nascimento e nacionalidade) e formulário com o rótulo
  "Nome" (nascimento, e-mail e telefone dos rótulos); sem rótulo, nenhum
  nome é adivinhado de texto corrido. PDF e DOCX com imagens passam sempre
  também pelo OCR, com o texto lido somado ao extraído (ex.: CNH digital,
  que só tem texto no rodapé). Na pessoa já cadastrada, o que foi lido só
  completa os campos vazios; nada que já existe é trocado (2026-12-12). O
  mesmo arquivo não é anexado duas vezes ao mesmo cadastro (comparação por
  índice cego do conteúdo). A mesma leitura abre de dentro da pessoa ou da
  empresa ("Completar dados com documento"), já ligada a ela: o documento
  vai para os anexos dela. Com a
  **leitura por IA** ligada (ADR-0030; só após o contrato com o provedor,
  marcado no console), "Ler com IA" complementa nomes, cargos e
  participações, com CPF, RG e demais identificadores mascarados no envio;
  o resultado entra na mesma conferência, campo a campo.
  **Leitura da imagem por IA** (adendo de 2026-12-12 ao ADR-0030; opcional):
  com a chave própria "Leitura de imagem por IA" ligada pelo administrador
  (desligada por padrão; só com o contrato marcado no console, e desmarcar o
  contrato desliga as duas leituras), "Ler a imagem com IA" envia a imagem
  (PNG, JPG, WebP) ou o PDF de até 2 páginas **inteiro, sem máscara**, ao
  provedor, só depois de quem cadastra confirmar o aviso (CPF, RG, foto e
  demais dados visíveis saem do Brasil). Voltam só dados de pessoas (nome,
  CPF válido, RG ou CNH com órgão e UF, nascimento, nacionalidade e
  passaporte; filiação não), como proposta na mesma conferência. Conta no
  limite diário e no consumo da IA (funcionalidade "imagem de documento");
  a auditoria registra quem, quando, tipo de arquivo, páginas e resultado,
  sem conteúdo. A leitura local continua sendo a primeira e a padrão; se a
  IA falhar ou o limite acabar, fica a leitura local.
* **Sem duplicidade:** CNPJ único por tenant (o sistema avisa e leva ao
  cadastro existente). Cada tenant tem o seu cadastro.
* **Empresa do contratante:** criada automaticamente com o tenant, com uma
  **marcação** (não é perfil nem papel) que impede a exclusão; nos deals,
  é escolhida e recebe papéis como qualquer outra.
* **Papéis:** a lista acima é copiada para cada tenant (como os perfis
  padrão) e é editável; papel em uso não pode ser excluído. Cada papel
  indica o **perfil de deal sugerido** para as pessoas daquela empresa; no
  deal, o administrador confirma. O papel é dado à empresa **dentro de
  cada deal** (item 8).

### Anonimização de clientes (incluída na V1 em 2026-11-18)

Funcionalidade de venda: quem envia documentos (tipicamente a vendedora ao
comprador) consegue **não revelar quem são os clientes**.

* **Anonimização** é uma entidade própria. O tenant pode ter **N
  anonimizações**; cada uma tem a sua lista de clientes e os seus códigos.
* **Onde vale:** quem cria a anonimização escolhe a quais **deals** ela se
  aplica (aos documentos desses deals).
* **Clientes da anonimização:** razão social, nome fantasia, **variações de
  grafia** (abreviações e outras formas como o nome aparece nos documentos,
  digitadas pelo usuário para a associação) e o **código**, gerado em
  sequência e **único dentro da anonimização** (`C00001`, `C00002`...).
* **Grupo econômico em 2 níveis:** clientes do mesmo grupo compartilham a
  raiz do código e ganham um sufixo (ex.: ABC e XYZ do mesmo grupo:
  `C00087.001` e `C00087.002`).
* **Importação de planilha** (XLSX ou CSV, modelo padrão) além do cadastro
  manual.
* **Substituição nos documentos:** ao enviar um documento num deal onde há
  anonimização aplicável, se ele contiver nomes de clientes (razão social,
  nome fantasia ou uma das variações), o sistema pergunta se deseja trocar
  pelos códigos. Vale para **qualquer usuário** com permissão de enviar
  documentos (inclusive o lado comprador).
* **Original e anonimizado:** os dois ficam guardados. O original tem
  acesso restrito (lista de acesso definida por quem envia, como nas
  versões de documento); o anonimizado é o que circula.
* A **tabela de correspondência** (código × nome) é sigilosa: visível só a
  quem o criador da anonimização der acesso.
* **Como funciona (construído em 2026-11-29, V1 + itens da V2):**
  * Menu **Cadastros › Anonimização**, com permissão própria na matriz
    ("Anonimização de clientes": ver, criar, editar, excluir). Cada
    anonimização só aparece para quem a criou, para quem recebeu acesso nela
    e para os administradores. Quem recebeu acesso vê e edita os clientes;
    negócios, acesso, renomear e excluir, só quem criou ou administrador.
  * Os nomes ficam **criptografados** com a chave do tenant; o código nunca
    muda depois de criado (os documentos já enviados usam o código), por isso
    o grupo econômico só é escolhido na inclusão. Clientes do mesmo grupo
    (mesmo nome de grupo, sem diferenciar acentos e maiúsculas) dividem a raiz.
  * **Importação** de planilha no modelo padrão (baixado na própria tela) ou
    **fora do modelo**: o sistema procura o cabeçalho nas 10 primeiras linhas
    (razão social, denominação, cliente, empresa, nome; fantasia, apelido;
    variações, grafias, siglas; grupo, holding), deduz as colunas pelo
    conteúdo quando não há cabeçalho e mostra a prévia para a pessoa ajustar
    antes de importar. Aceita XLSX, CSV, TXT e também DOCX e PDF (um cliente
    por linha). Nomes já cadastrados são ignorados.
  * **No envio ao data room:** se o documento (PDF com texto, Word, Excel,
    PowerPoint, CSV ou TXT) cita clientes de uma anonimização do negócio, a
    versão fica "esperando a decisão de quem enviou" (ninguém mais vê; não
    entra na busca) e abre a janela "Nomes de clientes no documento": quantos
    nomes e de quantos clientes (os nomes só para quem vê a tabela), mais os
    **nomes parecidos** (erros de grafia não cadastrados, até 20% de letras
    diferentes) para marcar. Opções: trocar pelos códigos (com a opção de
    guardar os parecidos marcados como variações), manter o original ou
    decidir depois (botão "Revisar anonimização" na lista).
  * **Troca:** sem diferenciar maiúsculas, minúsculas e acentos, respeitando
    o limite das palavras, o nome mais longo primeiro; siglas de 2 letras
    (ex.: "KS") só são trocadas escritas exatamente assim, em maiúsculas e
    como palavra inteira; termos de 1 letra não são procurados. Em Word e Excel também troca nomes partidos em
    trechos de formatação, texto excluído com controle de alterações, nomes de
    abas, propriedades do arquivo e planilhas embutidas. Em **PDF, tarja +
    código** (decisão de 2026-11-26): as letras do nome são removidas do
    conteúdo da página, uma tarja branca cobre o lugar e o código é escrito
    por cima; o arquivo é regravado sem o conteúdo antigo, sem metadados e
    sem anexos. No fim, o sistema lê o arquivo novo de novo e, se sobrar algum
    nome, **recusa** (não libera um arquivo que parece anonimizado e não está).
    PDF protegido por senha não é tratado; PDF escaneado e imagem (PNG, JPG,
    WebP) são lidos por OCR na hora (até 8 páginas), sempre como proposta
    a conferir (ADR-0029).
  * O original fica guardado à parte e só quem enviou, os administradores e
    quem vê a tabela podem baixá-lo ("Baixar original", auditado). A versão
    anonimizada ganha o selo "Anonimizado".
  * Formatos antigos do Office (DOC, XLS, PPT) não são lidos: a pergunta não
    aparece para eles.
  * **Imagens (2026-12-08, ADR-0029, adendo):** em negócio com anonimização,
    a versão com imagem (foto, PDF escaneado, PDF com tabela colada como
    imagem, Word ou PowerPoint com imagem) fica sempre retida até quem
    enviou decidir. O OCR lê as imagens em segundo plano e propõe uma tarja
    branca com o código sobre cada nome (parecidos só se a pessoa marcar);
    quando a leitura termina, quem enviou recebe o aviso, confere pela
    "Ver prévia" e escolhe trocar ou manter o original. A tarja é pintada
    na própria imagem; se algum nome ficou visível, a pessoa não libera,
    exclui a versão e envia um arquivo editado.

### Pessoa e usuário

* **Pessoa:** pessoa física registrada no tenant, vinculada a uma ou mais
  empresas, **com ou sem acesso ao sistema** (ex.: sócio cujos dados entram
  num contrato, funcionário citado numa diligência).
* **Usuário:** pessoa **com login**. Toda pessoa pode virar usuário ao ser
  convidada; nem toda pessoa é usuária.
* Cada empresa pode ter N pessoas e N usuários. Um usuário pode ter
  perfis diferentes em deals diferentes.
* **Campos da pessoa** (qualificação nos contratos): nome completo, e-mail,
  telefone, nacionalidade, estado civil, profissão, data de nascimento,
  endereço completo; **sensíveis, criptografados:** CPF, documento de identidade (RG ou CNH; órgão emissor
  e UF) ou documento estrangeiro. **Cônjuge:** nome, e-mail (para futuras
  assinaturas eletrônicas e avisos) e, criptografados, CPF, RG e regime de
  bens.
* **Vínculos com empresas:** uma pessoa pode ter vários vínculos, inclusive
  mais de um com a mesma empresa, com cargo (texto livre). Tipos de vínculo
  num **cadastro do tenant, extensível**, com os padrões: sócio (com
  percentual de participação), administrador, representante legal,
  procurador, funcionário e contato.
* **Pessoa e conta:** o convite pode partir do cadastro da pessoa. Ao
  aceitar um convite, se já existe pessoa com o mesmo e-mail no tenant, a
  conta é ligada a ela; senão, a pessoa é criada com nome e e-mail. O CPF só
  é exigido quando necessário (ex.: contrato).
* **Sem duplicidade:** CPF único por tenant (verificado por índice cego);
  **e-mail único por tenant quando preenchido** (pessoa pode não ter
  e-mail). Sem CPF, o sistema avisa sobre nomes parecidos.
* **Dados sensíveis mascarados** (ex.: `***.456.789-**`); "mostrar" revela
  para quem pode editar "Empresas e pessoas" e registra a visualização na
  auditoria. Exportações e API seguem a mesma regra.
* **Funcionários das empresas-alvo:** sem salário no cadastro na V1 (fica só
  nos arquivos de diligência); entram como pessoa comum, se necessário.

#### Exclusão de empresas e pessoas

* Exige a permissão de excluir em "Empresas e pessoas" **e** que o cadastro
  não esteja em nenhum deal, contrato ou valuation; senão, a opção é
  **inativar** (some das listas de escolha, o histórico fica). A exclusão
  definitiva a pedido do titular segue a anonimização (item 23).

### Deal (Negócio)

Processo de M&A (inicialmente aquisição). **Nas telas, e-mails e textos em
PT-BR chama-se "Negócio"**; "deal" fica só como nome interno (código,
banco e estes documentos). Pontos-chave:

* Uma compradora pode adquirir **mais de uma vendedora** (N CNPJs) no mesmo
  deal.
* Participantes: empresas com seus papéis e usuários com seu perfil naquele
  deal.
* **Participação e lado** (decidido em 2026-11-19):
  * Cada participação registra **qual empresa a pessoa representa** naquele
    deal; o lado (vendedor ou comprador) vem do papel dessa empresa. A mesma
    pessoa pode estar em lados diferentes em deals diferentes, com o mesmo
    perfil.
  * Ao incluir a pessoa, o sistema oferece só as empresas dela (vínculos)
    que já estão no deal: se houver uma, escolhe sozinho; se houver mais de
    uma, pede para escolher.
  * **Pessoa sem empresa** (ex.: consultor autônomo): o lado é escolhido
    direto na participação.
  * **Mesma empresa nos dois lados do mesmo deal** (conflito de interesse):
    **bloqueado**: uma empresa só pode estar em um dos lados de cada deal.
* Contém etapas, documentos, tarefas e contratos de serviço.
* Deal encerrado continua acessível para consulta.
* **Histórico do deal** visível a partir do cartão (kanban) ou da linha
  (tabela).

Regras do item 8 (questionário `perguntas-negocios.md`, respondido em
2026-11-19):

* **Campos:** número, nome interno, **codinome**, tipo de operação, lado do
  contratante (vendedor ou comprador), **objeto**, data de início, previsão
  de fechamento (opcional), valor estimado (opcional, em reais) e descrição.
  O lado comprador vê só o codinome, a descrição (depois do NDA) e os nomes
  das etapas; percentual, objeto, previsão, valor estimado e observações e
  responsáveis das etapas são internos do vendedor (2026-12-01).
* **Número:** sequencial e automático por tenant (N-0001, N-0002…).
* **Nome que aparece:** todos veem **número + codinome** (ex.: "N-0001
  Projeto Gadol"); o nome interno, que pode citar a vendedora, só para quem
  já pode ver a vendedora. **E-mails sempre com número + codinome.**
* **Tipo de operação:** cadastro auxiliar editável pelo tenant, começando
  com aquisição total, aquisição parcial (com percentual), fusão,
  incorporação e investimento (aporte); serve para filtro, relatório e
  e-book.
* **Objeto:** "Empresas específicas" ou "Grupo econômico" (escolhendo o
  grupo, que entra com as suas empresas; cada uma mantém papel e rateio).
  **Logo usado no deal** (e-book, OnePager): o do grupo, quando o objeto é
  o grupo; senão, o da vendedora (com várias, escolhe-se qual). Vem do
  cadastro, não é enviado no deal. A marca do sistema continua a do tenant.
* **Quem cria:** quem tem "Negócios × criar" (perfis Gestor e Equipe do
  contratante), e entra como Coordenador do deal; usuários externos nunca
  criam deals. A empresa do contratante entra automaticamente, com o papel
  vindo do lado do contratante, e quem criou entra representando-a.
* **Situação:** Em andamento, Suspenso, Concluído e Encerrado sem conclusão
  (com motivo: desistência da vendedora, da compradora, preço, diligência,
  outro). Concluído e encerrado ficam só para consulta; reabrir só por
  administradores do tenant, com auditoria. A etapa vem das etapas (item
  9), não da situação.
* **Exclusão:** só sem documentos, tarefas e mensagens, por quem tem
  "Negócios × excluir", com auditoria; depois disso, só encerrar.
* **Compradoras potenciais:** o papel "Compradora" pode ser dado a várias
  empresas, cada uma com a **situação no funil**: Prospectada → Teaser
  enviado → NDA assinado → Proposta recebida → **Escolhida** ou Descartada.
  Cada uma só vê o que lhe for liberado, nunca as outras compradoras.
  * **Descartada que volta** com nova proposta: volta para "Proposta
    recebida" **no mesmo deal**; cada proposta é um registro próprio em
    Ofertas e o histórico guarda as mudanças de situação.
  * **Antes do NDA** (Prospectada, Teaser enviado), as pessoas da
    compradora entram no sistema, mas veem o deal **só pelo codinome**, sem
    nome, CNPJ nem logo da vendedora; depois do NDA, passam a ver.
* **Período de exclusividade da escolhida:** início e duração em dias (ou
  data de fim); alertas ao lado vendedor (coordenador e participantes da
  vendedora) no início, no fim e com antecedência configurada pelo
  administrador do tenant nas configurações gerais (padrão: 15 e 5 dias
  antes); **linha do tempo do período na tela principal** para o lado
  vendedor.
* **Participantes:** incluir e remover pessoas do deal: administradores do
  tenant e o **Coordenador do deal**, com auditoria e aviso por e-mail. (No
  cadastro geral de pessoas, vale a permissão "Empresas e pessoas".)
  * **Pessoa sem usuário** participa como **contato** (sem perfil; pode ser
    responsável por tarefa fora do sistema); ao aceitar convite, recebe o
    perfil sugerido pelo papel, confirmado pelo administrador ou
    coordenador.
  * **Alcance:** nesta entrega só "deal inteiro"; por etapas com o item 9.
  * **Prazo da participação** (opcional): ao vencer, o acesso acaba sozinho
    e o coordenador é avisado; prazos aparecem no painel de alertas da tela
    principal.
  * **Ao remover:** o que a pessoa fez continua, com o nome dela; tarefas
    abertas dela ficam "sem responsável" para o coordenador redistribuir; o
    acesso acaba na hora.
* **Lista:** número, codinome (ou nome interno, para quem pode ver),
  vendedora(s), compradora escolhida, descrição (só para quem pode ver a vendedora; trocada pelo papel do contratante em 2026-11-19), situação, etapa,
  coordenador e início; filtros por situação, lado e tipo; busca por nome,
  codinome, número ou empresa. Cada pessoa vê só os deals em que participa
  (administradores veem todos).
* **Tela do deal:** cabeçalho (número, nome, situação, etapa) e abas
  Resumo, Empresas e Participantes; as demais (Etapas, Documentos, Tarefas,
  Mensagens, Contratos, Valuation, E-book, Ofertas, Histórico) aparecem
  quando existirem. Entra na busca do cabeçalho.
* **Histórico:** eventos de auditoria do deal em linguagem simples,
  respeitando o que a pessoa pode ver.
* **Avisos** (sino e e-mail): pessoa incluída (com link); pessoa removida
  (só no sino); mudança de situação para Suspenso, Concluído ou Encerrado;
  **troca de etapa**; e eventos de prazo: início e fim da exclusividade,
  vencimento do prazo de participação etc. Avisos de documentos, e-book e
  mensagens: ver "Mensageria e avisos" (índice de todos os avisos).
* **API:** junto com as chaves de API (itens 25 e 26). **Sem dados de
  demonstração** por enquanto (o responsável cadastra um caso real).
* **Lado do contratante pelo papel** (ajuste de 2026-11-19, na construção):
  ao criar, escolhe-se o **papel** da empresa do contratante (ex.:
  "Escritório de advocacia da vendedora"); o lado vem desse papel. Cada
  papel tem um **lado** (vendedor, comprador ou nenhum), editável nos
  cadastros auxiliares. As empresas do objeto entram com o papel
  "Vendedora".
* **Regras de apoio** (2026-11-19): o negócio não fica sem Coordenador; a
  empresa do contratante fica com ao menos um papel; empresa com
  participantes só sai depois deles; papel e tipo de operação em uso não
  podem ser excluídos.
* **Andamento do negócio** (respostas N1–N6, 2026-11-19):
  * **Funil de compradoras** (ajuste de 2026-11-19): aba em kanban no
    negócio (colunas = situações; arrastar o cartão muda a situação; cada
    cartão mostra a equipe e o histórico de mudanças). Move o funil quem
    está do **lado vendedor** e tem a permissão "Funil de compradoras ×
    editar" (padrão: Coordenador, Advogado e Advisor; Representante só vê).
    Ao escolher, o sistema oferece descartar as demais. **Descartada perde o
    acesso na hora**, com a sua equipe; se voltar ao funil, os acessos
    voltam como estavam. No kanban de negócios (item 15), o cartão na etapa
    Prospecção mostrará o resumo do funil.
  * **Exclusividade:** com a compradora escolhida; início e duração (ou
    data de fim); **prorrogações** com histórico (de, para, motivo). Avisos
    (sino e e-mail) ao lado vendedor no início, no último dia e com as
    antecedências das **Configurações gerais** (padrão 15 e 5 dias); cada
    aviso sai uma vez; a prorrogação recomeça os avisos. Tarefa diária às
    8 h (Brasília), que também avisa o Coordenador quando vence o prazo de
    uma participação.
  * **Situação:** suspender, retomar, concluir e encerrar (com motivo) por
    quem edita o negócio; concluído e encerrado ficam só para consulta;
    reabrir só administradores. Participantes são avisados (sino; e-mail
    para suspenso, concluído e encerrado). Administradores podem **encerrar
    os acessos externos** (quem não representa o contratante) de uma vez.
  * **E-mail ao incluir participante** com usuário (número + codinome e
    link); contato sem usuário não recebe.
  * **Histórico:** aba com os eventos do negócio; o lado comprador vê só os
    eventos gerais (criação, edição, situação), com "Lado vendedor" no lugar
    do nome de quem agiu do lado vendedor e sem o motivo do encerramento
    (2026-12-01).
* **Equipe da compradora** (decidido em 2026-11-19): empresa do lado
  comprador que não é compradora (escritório, advisor, contabilidade,
  auditora) fica ligada à compradora **para quem trabalha** e vê o negócio
  como ela: só número e codinome antes do NDA dela; a vendedora depois.
  * **Uma compradora no negócio:** a ligação é automática, sem pergunta;
    quem entrou antes da primeira compradora é ligado a ela quando ela
    entra.
  * **Duas ou mais:** ao incluir a empresa, escolhe-se para qual
    compradora ela trabalha.
  * Pessoas do lado comprador nunca veem as outras compradoras nem as
    equipes delas; a compradora só sai do negócio depois da sua equipe.

### Valuation

Processo próprio e independente, no mesmo nível do deal, usado
principalmente pelo advisor.

* **Finalidades:** definir o preço pedido pela vendedora, preparar a
  negociação, avaliar ofertas recebidas e alimentar o e-book.
* **Criado por qualquer usuário com permissão** (menu Valuation × criar),
  de qualquer lado (vendedor ou comprador). Decidido em 2026-11-18.
* **Pode existir sem deal** (avaliação avulsa de uma empresa); o **criador**
  pode ligá-lo a um deal, e então ele fica ligado ao deal e à(s)
  empresa(s) avaliada(s).
* **Quantidade livre:** um deal pode ter vários valuations (ex.: um do lado
  vendedor e outro do lado comprador).
* **Visibilidade definida pelo criador**, como na lista de acesso por versão
  de documento: quem cria escolhe, por **usuário e/ou perfil**, quem vê. Ligar
  a um deal não amplia essa visibilidade. Objetivo: sigilo entre os lados (o
  valuation do comprador revela quanto ele pagaria). Administradores do
  tenant veem todos, com auditoria (`perfis-e-permissoes.md`).
* **Mesmos campos para os dois lados** (decidido em 2026-11-18): o
  valuation não tem "lado"; quem cria e a visibilidade escolhida bastam.
  Campos específicos do comprador ficam no backlog futuro.
* **Deal com várias vendedoras: um valuation único do conjunto**, com
  DRE e documentos de cada empresa, e o **percentual de cada empresa sobre
  o total** (rateio). O critério do rateio é registrado (ex.: faturamento
  de cada empresa sobre o do grupo) e o percentual pode ser definido em
  qualquer etapa, comumente no QPA.
* **Acesso:** pelo modelo de permissões (montar, comentar, aprovar e ver são
  permissões), dentro da visibilidade definida pelo criador. Padrão no
  valuation do lado vendedor: advisor monta, vendedora vê, comenta e aprova;
  **lado comprador sem acesso**.
* **Métodos:** fluxo de caixa descontado, múltiplos de mercado (EV/EBITDA,
  EV/Receita, EV/ARR), transações comparáveis, patrimonial ajustado e
  múltiplo de faturamento recorrente ou "regra de bolso" do setor.
* **Resultado:** valor de cada método **e** valor final ponderado, com peso
  configurável por método (soma dos pesos = 100%). **Pesos de um valuation
  novo** (2026-11-30): fluxo de caixa descontado 40%, múltiplos 30%,
  transações 30%, patrimonial e regra de bolso 0%. Método com peso 0% fica
  **fora do comparativo** (tabela de métodos, gráfico, PDF e Excel), também
  nos valuations já gravados (que mantêm os pesos que têm).
  **Método sem dados** (2026-12-01): transações comparáveis sem nenhuma
  transação com múltiplo, múltiplos de mercado todos zerados, regra de bolso
  com múltiplo zerado ou conta que não fecha ficam "sem dados" (sem valor,
  com aviso) e saem do ponderado; o peso deles é redistribuído entre os
  métodos com dados, na proporção dos pesos de cada um. Os pesos também se
  editam direto na aba "Métodos e ponderação" (quem edita o valuation).
* **Remover valuation** (2026-12-01): na lista e no detalhe, para quem tem
  "Valuations × excluir" e criou o valuation (ou é administrador), com
  janela de confirmação; exclusão definitiva com as versões e a lista de
  acesso, auditada. Vale igual para valuations ligados a negócio.
* **Preenchimento em abas:** dados gerais e DRE; uma aba por método, na
  ordem dos métodos (começa pelo fluxo de caixa, com o WACC); ponte EV →
  equity; pesos e cenários; faixa e tese; rateio; visão do comprador.
* **Cenários** (pessimista, base, otimista) e **tabelas de sensibilidade**.
* **Tese do setor:** campo para os múltiplos de EBITDA e de faturamento
  usados no segmento da vendedora, com documentos ou links que os comprovem.
* **Faixa de valor esperado:** valor **mínimo** e valor **máximo**
  esperados, opcionais. No lado vendedor: mínimo = abaixo disso não vende
  (expectativa da vendedora); máximo = preço pedido/ancoragem. No lado
  comprador: mínimo = oferta inicial; máximo = teto acima do qual desiste.
* **Painel visual** confrontando todos os números: métodos, valor final,
  faixa mínimo–máximo × realidade, ofertas recebidas.
* **Dados de entrada (V1):** digitados ou importados por arquivo (modelo
  padrão de planilha). DRE de 3 anos; demais dados conforme o método
  (balanço, projeções, ajustes de EBITDA, dívida líquida, capital de giro,
  contingências, regime tributário). Taxa de desconto (WACC) digitada.
* **Versões e aprovação**, como o e-book (comentários entre versões). Aprova
  quem tiver a permissão "aprovar" naquele valuation, de qualquer lado.
* **No e-book:** inclusão dos números do valuation é **opcional**, porque a
  vendedora costuma não expô-los até receber ofertas. Quem monta o e-book só
  puxa números dos valuations que pode ver.
* **Saída na V1:** tela com resumo e gráficos.

Demonstração (item 18, **simulado**, construído em 2026-11-23):

* Menu **Valuations** (quem tem "Valuations × ver") com **um valuation
  fictício completo** (empresa, DRE e transações fictícias): abas Painel,
  Premissas, Métodos e ponderação, Cenários e sensibilidade, Rateio entre
  vendedoras, Tese do setor e Comparação com ofertas.
* **Contas reais sobre números fictícios** (`src/config/valuation.ts`, as
  mesmas que a versão real vai usar): fluxo de caixa descontado (5 anos,
  WACC e perpetuidade), múltiplos (média de EV/EBITDA, EV/Receita e
  EV/ARR), transações comparáveis (mediana), patrimonial ajustado e regra
  de bolso; valor do equity = valor da firma menos dívida líquida e
  contingências; ponderado pelos pesos (100%); cenários pessimista, base e
  otimista; tabela de sensibilidade WACC × perpetuidade; rateio do
  ponderado entre as vendedoras pelo percentual e critério registrados.
* **Painel:** um eixo em R$ milhões com uma barra por método, a faixa
  mínimo–máximo sombreada, o ponderado tracejado e as ofertas como
  losangos.
* **Comparação com ofertas reais:** a pessoa escolhe um negócio que vê, e
  entram as ofertas dele que ela vê (total da oferta, percentual sobre o
  ponderado e posição na faixa), com aviso de que o valuation é fictício.
* Consulta auditada (`valuation.visualizado`); API `GET
  /v1/valuations/demonstracao?negocio=`. O e-book, com a opção marcada,
  mostra o ponderado e a faixa deste valuation.
* O exemplo fictício continua em Valuations › "Ver um valuation de exemplo".

Valuations reais (V2, construído em 2026-11-29):

* **Criar:** título, empresa avaliada e negócio opcional (só negócios que a
  pessoa vê); começa em branco (DRE de 3 anos até o ano anterior, projeção
  de 5). Ligar a um negócio não amplia quem vê.
* **Quem vê:** quem criou, a lista de acesso que ele define (pessoas e/ou
  perfis do tenant) e os administradores (consulta auditada). O lado
  comprador não vê, a menos que seja incluído.
* **Editar números** (permissão "Valuations × editar"): DRE, projeção,
  conversão em caixa, perpetuidade, WACC digitado **ou por componentes**
  (Ke = taxa livre de risco + beta × prêmio de mercado + risco país + prêmio
  específico; WACC = Ke × (1 − peso da dívida) + Kd × (1 − alíquota) × peso
  da dívida; o beta do setor e os prêmios são **sugeridos pela tabela de
  referência da RGRUBER**, mantida no console com data e fonte de cada
  número, e a taxa livre de risco pelo Banco Central; quem monta pode
  mudar), múltiplos, transações, patrimonial, regra de bolso, pesos (soma
  100%), cenários, faixa, tese, rateio e **visão do comprador**. Mudar os
  números volta o valuation a rascunho.
* **Ponte EV → equity:** valor da firma pelo fluxo de caixa − dívida líquida
  − contingências + ajuste de capital de giro (real menos o normal).
* **Visão do comprador** (opcional): valor para o comprador = equity
  ponderado + valor presente das sinergias (à TIR-alvo, pelos anos
  informados) − custos de integração; financiamento (capital próprio ×
  dívida e juros) e retorno do capital próprio contra o prazo desejado.
* **Ofertas do negócio ligado:** total nominal e **valor presente** (parcelas
  e earnout trazidos à data da oferta pelo WACC), e o percentual sobre o
  ponderado; só as ofertas que a pessoa vê.
* **Versões e aprovação:** gravar versão guarda uma fotografia dos números,
  com comentário; aprovar vale para a última versão (permissão de editar).
* **Saídas:** PDF (resumo) e Excel (resumo, métodos, DRE e projeção, ponte,
  cenários e ofertas), com permissão "baixar" e auditoria.
* Ainda não: importação da planilha-modelo, busca automática dos dados de
  mercado do WACC (fonte a decidir) e integração contábil.

### Ofertas

* Registro das **ofertas recebidas** de compradores, na negociação informal
  ou no Term Sheet (ou LOI, ou MOU).
* Guarda a **estrutura de pagamento**: parcela à vista, parcelas a prazo,
  earnout e condições.
* Comparação das ofertas com o valuation no painel visual.
* **Quem vê:** definido por quem registra a oferta (lista de acesso,
  pré-preenchida com o próprio lado), para que uma compradora não veja a
  oferta de outra.
* **Preço único para várias vendedoras:** o preço fechado (total, parcelas,
  earnout) é rateado entre as empresas vendedoras pelo percentual definido
  (ex.: 70% e 30%), com o critério registrado.

Regras construídas (item 32, respostas O1–O4, 2026-11-22):

* **Campos:** compradora (do funil do negócio), data, instrumento
  (informal, Term Sheet, LOI, MOU), enterprise e equity value, parcela à
  vista, parcelas a prazo (valor e vencimento), earnout (fórmula e valor
  estimado), retenções/escrow, condições precedentes, validade, garantias
  da compradora e da vendedora, índice e condições de correção das
  parcelas, condições de transição, exclusividade proposta, não
  concorrência, observações e arquivos (conferidos e com download
  auditado).
* **Ligação com o funil (pergunta do O1):** registrar uma oferta leva a
  compradora a "Proposta recebida", se ela ainda estava antes (prospectada,
  teaser ou NDA), com registro no histórico. Escolher ou descartar continua
  no funil; uma descartada que volta é movida pelo funil.
* **Rodadas (O2):** contraproposta é uma nova oferta que aponta a anterior
  da mesma compradora (rodada 2, 3…).
* **Quem vê:** matriz "Ofertas" e lista de acesso de quem registra (já com
  o próprio lado); por perfil, só no grupo de quem registrou. A equipe de
  uma compradora nunca vê a oferta de outra, mesmo que incluída na lista.
* **Parcelas (ajuste de 2026-11-23):** cada parcela a prazo vence numa
  **data fixa** ou em **meses após o closing** (o mais comum: +12, +24,
  +60…). Enquanto o closing não acontece, os vencimentos e o valor presente
  usam a previsão de fechamento do negócio (sem ela, a data da oferta).
* **Comparação (O3):** total (à vista + parcelas + earnout estimado) e
  valor presente no closing pela taxa anual informada na tela (o earnout
  entra sem desconto); só para quem vê todas as ofertas. A faixa do
  valuation entra quando o valuation existir (item 18); na demonstração, a
  comparação com o valuation fictício fica na tela do valuation (aba
  Comparação com ofertas).
* **Rateio (O4, ajuste de 2026-11-23):** faz parte da oferta (aba Rateio
  do cadastro da oferta), com percentuais das vendedoras somando 100% e o
  critério; não há mais rateio solto no negócio (o percentual antigo do
  negócio só serve de sugestão). Só aparece para quem vê as vendedoras.
* **Oferta escolhida e Condições da oferta (2026-11-23):** o lado vendedor
  com "Ofertas × editar" escolhe uma oferta ("Escolher esta oferta"; só uma
  por negócio, trocar é permitido). A compradora vai a "Escolhida" no funil
  (sem descartar as outras) e **todos os atributos da oferta** (valores,
  parcelas, earnout, retenção, condições, garantias, prazos e rateio) vão
  para a aba **Condições da oferta** do negócio, como sugestão: quem pode
  editar ofertas ajusta o que mudar na negociação; o botão **Oferta
  original** mostra, só para consulta, as condições como estavam na
  escolha. Quem não vê a oferta escolhida não vê as condições.
* **API:** listar e registrar ofertas; listar, ver e criar contratos;
  links de download dos arquivos (auditados).

### E-book e OnePager

Material de apresentação da empresa vendedora a potenciais compradores,
montado pelo advisor, em geral durante a prospecção (tarefa importante, mas
opcional).

* **Quatro documentos por deal:** e-book **teaser** (anônimo, antes do NDA),
  e-book **completo** (depois do NDA), **OnePager teaser** e **OnePager
  completo**.
* **Formato na versão 1:** PDF (outros formatos no backlog).
* **Arquivos no data room (decisão de 2026-11-24, opção B):** cada versão
  do e-book ou do OnePager é uma versão de documento do data room, nas
  categorias padrão "E-book teaser", "E-book completo", "OnePager teaser" e
  "OnePager completo" (criadas em todos os tenants). Antivírus, busca por
  conteúdo, lista de acesso e downloads auditados valem para elas. O fluxo de
  revisão, aprovação e liberação fica por cima, na gaveta do funil; liberar
  ao comprador dá às pessoas do lado comprador acesso àquela versão no data
  room (completos só depois do NDA). Sem arquivo enviado (demonstração), a
  versão recebe um PDF de exemplo.
* **Conteúdo:** combinação de dados digitados no sistema, puxados do
  cadastro da empresa e do valuation, e arquivos anexados.
* **Identidade visual:** do tenant, da empresa vendedora (logo enviada no
  deal), do advisor da vendedora, ou combinação, à escolha do usuário.
* **Versões e revisão:** cada versão recebe comentários da vendedora antes
  de o advisor produzir a próxima.
* **Liberação ao comprador:** a vendedora muda o status para "disponível ao
  comprador", o que inclui os participantes do lado comprador na lista de
  acesso daquela versão (e-book tratado como documento; ver
  `perfis-e-permissoes.md`); o sistema envia e-mail aos usuários do
  comprador com link para a tela no sistema, onde visualizam ou baixam o PDF.
  **Com alçada (2026-12-08):** a liberação segue as alçadas dupla e
  simples dos documentos (ver "Liberação ao lado comprador com alçada").
  **Por compradora (2026-12-01):** ao liberar, escolhem-se as compradoras
  (atalho "Todas as compradoras"; o completo só para quem já passou do NDA);
  cada compradora vê só as versões liberadas para ela e quem entra depois só
  vê quando for liberada (pode-se liberar de novo a outras). Quem criou,
  aprovou e liberou aparece ao comprador como "Lado vendedor". Versões
  liberadas antes valem para as compradoras do negócio naquela data.

Estrutura sugerida (aprovada; referência complementar: info memo enviado
pelo responsável):

| Seção | E-book completo | Teaser |
|---|---|---|
| Capa com codinome do projeto | Sim | Sim |
| Aviso legal | Sim | Sim |
| Agenda | Sim | Sim |
| Sumário executivo e grandes números (KPIs) | Sim | Sim, números em faixas |
| Histórico e marcos | Sim | Sem nomes nem datas identificáveis |
| Produtos e serviços | Sim | Genérico |
| Mercado, ecossistema e concorrência | Sim | Sim |
| Clientes: perfil, concentração e casos | Sim | Sem clientes nomeados |
| Operação, equipe, sócios e organograma | Sim | Sem nomes |
| Parcerias | Sim | Genérico |
| Estrutura societária | Sim | Não |
| Plano de negócios e prioridades | Sim | Resumido |
| Dados financeiros (histórico e projeções) | Sim | Em faixas |
| Tese de investimento | Sim | Sim |
| Estrutura da transação proposta | Sim | Resumida |
| Próximos passos e contatos do advisor | Sim | Sim (só o advisor) |

**OnePager:** uma página com destaques, grandes números e tese (versões
teaser e completa).

Regras construídas (item 19, **simulado**: fluxo real e PDF de exemplo,
2026-11-23):

* **Aba "E-book" no negócio**, com os quatro materiais; cada um tem
  versões numeradas (1, 2, 3…), identidade visual escolhida (escritório,
  vendedora, advisor ou combinada), observações e a opção de incluir os
  números do valuation.
* **Situações:** em revisão → aprovada → disponível ao comprador. Cria
  quem tem "E-book × criar" (advisor, coordenador); comenta e aprova quem
  tem "comentar" e "aprovar" (em geral a vendedora), enquanto a versão está
  em revisão; libera quem tem "liberar", só depois de aprovada. Excluir só
  em revisão. Tudo isso só do lado vendedor (e administradores).
* **Lado comprador:** vê só as versões disponíveis; os materiais
  **completos só para compradoras que já passaram do NDA** no funil (NDA,
  proposta ou escolhida). Não vê os comentários da revisão. Ao liberar, quem
  passa a ver recebe aviso no sino ("<material> disponível para você", com
  link para a aba Compradoras), diferente do aviso de documento novo: cita
  o material (teaser, e-book etc.), vale só para o lado comprador escolhido
  na liberação e ainda não tem e-mail (fica para a versão real). A
  liberação conta como aprovada na dupla checagem do data room.
* **PDF de exemplo:** "Abrir PDF" monta na hora um PDF com a estrutura
  aprovada (teaser com as seções resumidas e sem estrutura societária;
  OnePager só com sumário, tese e próximos passos) e textos de
  demonstração; com o valuation marcado, entra a faixa de valor do
  valuation. Lado vendedor precisa de "baixar"; o comprador abre o que foi
  liberado a ele. Tudo auditado (`ebook.*`).
* **API:** `GET/POST /v1/negocios/{id}/ebook`, `POST /v1/ebook/{id}/comentarios`,
  `/aprovar`, `/liberar` e `GET /v1/ebook/{id}/pdf`.
* Ainda não: geração automática do conteúdo, upload do PDF final e logo da
  vendedora no negócio, e-mail ao comprador.

### Contrato de serviço

Contrato de prestação de serviço ligado ao processo, com **tipo**:

* Mandato do advisor (ex.: vendedora contrata advisor para vender a empresa)
* Contrato de honorários advocatícios
* Outros tipos no futuro (contabilidade, auditoria)

Campos de referência: partes, escopo, exclusividade, vigência, honorários,
success fee e documentos.

* **Quem vê:** definido por quem cria o contrato (lista de acesso,
  pré-preenchida com o próprio lado); cada lado vê os seus contratos e os
  que lhe forem liberados.

Regras construídas (item 17, respostas C1–C3, 2026-11-22):

* **Partes:** uma ou mais contratantes e contratadas (empresas do cadastro;
  no negócio, as que a pessoa vê nele e a empresa do contratante).
* **Condições:** objeto, assinatura, vigência, exclusividade (com data),
  honorários fixos (retainer) com periodicidade e a marca "descontados do
  success fee", success fee (percentual e mínimo), forma de pagamento e
  conta da contratada (mostrada mascarada). Simulação do success fee sobre
  um valor: o maior entre percentual e mínimo, menos o retainer pago quando
  descontado.
* **Honorários combinados (2026-11-23):** fixos e/ou **variáveis apurados
  por mês**, junto com o success fee. Os variáveis têm critério (horas
  trabalhadas × valor-hora; percentual sobre uma base descrita; ou outro
  critério descrito), limite mensal opcional e dia do fechamento (1 a 28).
* **Apurações mensais (2026-12-02):** aba "Apurações" do contrato com
  honorários variáveis. Quem pode editar o contrato lança, por competência
  (AAAA-MM, nunca de mês futuro), as **horas** (critério "horas"), a **base
  do mês** (critério "percentual") ou o **valor apurado** (critério "outro",
  em que não há fórmula e o valor é digitado). Cálculo: horas × valor-hora;
  base × percentual; valor direto. Se houver **limite mensal**, o valor final
  é o menor entre o calculado e o limite (guarda os dois e marca "limite
  aplicado"). Interpretações simples adotadas: uma apuração por competência;
  lançar de novo a mesma competência **substitui** a anterior (auditoria
  `contrato.apuracao_lancada` ou `contrato.apuracao_substituida`, sem
  observação nem dados pessoais); lançar já é confirmar (não há rascunho);
  o "dia do fechamento" continua só informativo; a apuração não muda o valor
  do retainer nem do success fee. **Aviso ao financeiro:** a cada lançamento,
  e-mail ao financeiro de cada contratada (mesmo cadastro do "Enviar ao
  financeiro") com competência e valor; sem e-mail cadastrado (ou se o
  envio falhar), notificação interna a quem criou o contrato. Negócio
  concluído ou encerrado: só consulta. Ainda não: excluir uma apuração,
  API e MCP para as apurações.
* **Recebimento (2026-11-23):** a contratada recebe na conta bancária ou
  pela **chave PIX** de uma conta do cadastro dela (a chave aparece
  mascarada); PIX só com conta que tenha chave cadastrada.
* **Campos de valor** com máscara de reais (digita-se só números).
* **Avulso (C2):** cria quem pode criar negócios; veem quem criou, os
  administradores e as pessoas da lista; edita quem vê e pode editar
  negócios; exclui quem criou ou administrador. Ligado a um negócio, passa
  às regras do negócio e não muda mais de negócio.
* **No negócio:** matriz "Contratos" (ver, criar, editar, excluir, baixar);
  acesso por perfil só no grupo de quem criou (lado vendedor ou a mesma
  compradora), como no data room. Negócio concluído ou encerrado: só
  consulta.
* **Arquivos:** versões numeradas, com tipo real e antivírus conferidos;
  download auditado. Excluir uma versão (desde 2026-12-12): quem pode
  excluir o contrato e vê o arquivo (o restrito, com CPF, só quem o gerou),
  com "Confirme que é você"; o arquivo é apagado e a exclusão é auditada.
* **Financeiro (C3):** "Enviar ao financeiro" manda ao e-mail do financeiro
  de cada contratada (novo campo no cadastro da empresa) os dados para nota
  fiscal e cobrança: contratantes (razão social, CNPJ, endereço), condições
  e a conta mascarada. Fica registrado quando foi enviado.
* Empresa que é parte de contrato não pode ser excluída (só inativada).
* Pendente: quadro de contas dos assessores para anexos do QPA (C4), com a
  geração de documentos do processo.

### Etapas

* **Cadastro padrão** de etapas no tenant, copiado para cada deal e
  **adaptável** por deal (incluir, remover, renomear, reordenar).
* **Subetapas** (ex.: diligência quebrada em várias diligências, com
  empresas e documentos próprios).
* **Relação entre etapas:** dependente (só começa após outra), em paralelo
  ou pulada (ex.: closing junto com a assinatura do QPA, sem condições
  precedentes).
* **Visualização e manuseio gráficos** das etapas do deal (forte desejo de
  usabilidade).

Regras construídas (itens 9 e 10, respostas E1–E7, 2026-11-19):

* **Cadastro auxiliar "Etapas padrão"**: incluir, renomear, reordenar,
  desativar; subetapas padrão (Diligência jurídica, contábil e financeira,
  fiscal e trabalhista). Copiadas para cada negócio novo; negócios
  existentes não mudam.
* **No negócio** (aba Etapas): situação Não iniciada · Em andamento ·
  Concluída · Pulada; datas previstas e reais (iniciar e concluir preenchem
  as reais); incluir, remover (só não iniciadas), reordenar; um nível de
  subetapas; quem tem "Etapas × editar" naquela etapa muda a situação.
* **Dependência só avisa**: por padrão cada etapa depende da anterior;
  iniciar antes pede confirmação. "Sem dependência" = em paralelo.
* **Etapa principal**: a em andamento mais avançada ("+1 em paralelo");
  aparece no cabeçalho e na lista de negócios; a troca avisa os
  participantes (sino).
* **Alcance por etapa**: a participação pode valer só para algumas etapas
  ou subetapas; a pessoa vê só essas (e a etapa-mãe como contexto).
* **Escala na linha do tempo** (2026-11-19): cada etapa padrão tem uma
  escala (padrão 100%; pós-closing 20%, porque dura anos); a linha do tempo
  encolhe o período dela na mesma proporção. Copiada para o negócio e
  ajustável na etapa do negócio.
* **Etapa padrão pode ser excluída** (com as subetapas): os negócios têm
  cópias próprias e não mudam.
* **Linha do tempo** (item 10): barras pelas datas, só leitura; a edição
  gráfica (arrastar e ligar dependências) aparece como demonstração.
* **Diagrama** (item 10, simulado, construído em 2026-11-23): terceira
  forma de ver a aba Etapas (Lista · Linha do tempo · Diagrama), com as
  etapas reais do negócio em colunas: quem depende de outra fica na coluna
  seguinte, com seta; quem não tem dependência fica na coluna da anterior
  (em paralelo); subetapas dentro da etapa-mãe; cor pela situação. Clicar
  (ou Tab e Enter) mostra os detalhes da etapa (datas, dependência,
  subetapas) com os links para documentos e tarefas dela; zoom de 50% a
  160%. "Editar no diagrama" deixa arrastar as caixas, mas **nada é
  gravado** (aviso de demonstração); a edição real continua na lista.

Etapas padrão:

1. **Prospecção** (com e-book e valuation como tarefas opcionais em
   paralelo)
2. **Negociação informal** (telefone, WhatsApp, e-mail, presencial)
3. **Term Sheet** (ou MOU, ou LOI)
4. **Diligência** (due diligence; pode ter várias subdiligências)
5. **QPA** (ou SPA: acordo de compra e venda)
6. **QPA → Closing** (cumprimento das condições precedentes)
7. **Closing** (fechamento; pagamento da parcela à vista)
8. **Pós-closing** (datas de transição, earnout e parcelas a prazo; a
   última costuma vencer cerca de 5 anos após o closing)

### Documentos

* **Documento é uma entidade com versões.** Cada versão guarda arquivo,
  usuário que enviou, data e hora, e comentários.
* No upload, o usuário indica se é **nova versão** de um documento existente
  ou **documento novo**.
* A interface mostra os documentos com seu status e permite **expandir e
  recolher** as versões de cada um.
* Atributos para **classificação, agrupamento e filtragem**.
* Tipos predominantes: XLSX, PDF e DOCX; tamanhos variáveis.
* **Cadastro de documentos** (catálogo do tenant) com a indicação de
  **obrigatório ou opcional** em cada contexto: no deal, na etapa/subetapa
  e no valuation. Diligências usam listas de centenas de documentos com
  checklist próprio. Quando o deal tem várias vendedoras, os documentos são
  pedidos por empresa vendedora.
* **Lista padrão de documentos por etapa e subetapa**, no cadastro padrão de
  etapas, editável em cada deal.
  * **Construído em 2026-12-02 (parte):** Configurações › Etapas lista, para cada
    etapa e subetapa padrão, os documentos padrão (nome + template opcional de
    destino Negócio; tabela `etapa_padrao_documento`). Na etapa do negócio
    (aba Etapas › lista), "Documentos padrão" mostra os da etapa de origem e,
    nos que têm template, "Gerar do template": grava a versão no data room, na
    etapa, com o nome do documento padrão e a origem de template (mesma geração,
    permissões e auditoria dos templates). Ainda sem cópia por negócio nem
    obrigatório/opcional (ver backlog).
  * **Endereços nas tags (2026-12-02):** empresas das partes já tinham endereço
    completo e por campos; agora também sócios, signatários e representantes
    (`{{#socios}}{{endereco}}{{/socios}}` etc.), com o endereço cadastrado em
    Pessoas (dados-pessoais.md).
  * **Sócios da compradora (2026-12-12):** lista `sociosCompradora` nos
    templates de Negócio e Oferta, com os sócios e representantes da
    compradora escolhida (na oferta, a da oferta): nome, cargo, e-mail,
    empresa, endereço e CPF (mesmas regras do CPF). Fica fora dos materiais,
    que vão a todas as compradoras.
  * **Cidade e UF (2026-12-12):** na análise pelo contexto, "Cidade/UF" ou
    "Cidade - UF" viram duas tags (cidade e UF); o separador fica no modelo.
* **Aviso de documento novo** (2026-12-07): quando uma versão do data room
  fica disponível para alguém, cada pessoa que passou a vê-la recebe um
  aviso no sino: no envio concluído, na inclusão em "quem vê" e na
  aprovação da liberação ao lado comprador. Na **decisão da anonimização**,
  só quem é do mesmo lado de quem enviou (o lado oposto não precisa desse
  aviso; ele recebe o seu quando a liberação for aprovada). Não recebem:
  quem enviou, quem alterou a lista e administrador que não participa do
  negócio. O e-mail sai agrupado por pessoa e negócio, só com a quantidade
  e sem o nome dos documentos, se o aviso não foi lido em 10 minutos
  (tarefa a cada 15 minutos).
* **Liberação ao lado comprador com alçada dupla ou simples** (2026-12-07;
  adendo ao ADR-0013): versão enviada pelo lado vendedor só aparece para
  alguém do lado comprador (pessoa escolhida ou "Todos os participantes")
  depois que **um aprovador** aprova. Aprovador = pessoa com **alçada**
  marcada individualmente em Usuários e acesso, além do perfil; precisa ver
  o documento e ser do lado vendedor (ou administrador). **Basta um.**
  * **Alçada dupla** ("Liberação ao lado comprador - alçada dupla"): aprova
    ou recusa pedidos de outras pessoas; o próprio pedido (de quem enviou ou
    alterou a lista) precisa de outro aprovador.
  * **Alçada simples** ("Liberação ao lado comprador - alçada simples"):
    também libera sozinha os próprios pedidos: o pedido é aberto e aprovado
    na hora (auditados os dois, com `alcada: "simples"`). Com OCR em
    andamento, fica pendente e a pessoa aprova depois.
  * A ajuda ("?") com estas regras fica na tela do usuário, ao lado de
    "Quem vê" e ao lado de "Aguardando aprovação" no data room.

  Regras:
  * O lado vendedor vê a versão na hora, com "Aguardando aprovação para o
    lado comprador"; os aprovadores que veem o documento recebem aviso no
    sino.
  * Aprovar grava a lista aprovada; o lado comprador vê só quem está na
    lista atual **e** na aprovada: incluir alguém abre novo pedido;
    remover vale na hora.
  * Imagem ou PDF escaneado só pode ser aprovado depois que a leitura de
    texto (OCR) terminar, para o aviso de nomes de clientes chegar antes.
  * Recusar (botão ao lado de "Aguardando aprovação", na coluna da versão)
    mantém fechado ao lado comprador e não muda a lista de quem vê; para
    pedir de novo, altera-se "quem vê".
  * Depois da decisão, quem pediu e quem enviou recebem aviso no sino;
    aprovada, quem passou a ver recebe o aviso de documento novo.
  * Auditoria: pedido, aprovação e recusa (`documento.liberacao_*`) e a
    alçada (`usuario.alcada_liberacao.alterada`, com a confirmação
    "Confirme que é você"). Pedido, aprovação e recusa também aparecem no
    histórico do negócio, só para o lado vendedor e administradores.
  * **E-book e OnePager (desde 2026-12-08):** as mesmas alçadas. "Liberar
    ao comprador" (com "E-book × liberar") abre um pedido com as
    compradoras escolhidas; quem tem alçada simples libera na hora; os
    demais esperam um aprovador (alçada, lado vendedor ou administrador,
    que vê o material), avisado no sino. A versão mostra "Aguardando
    aprovação para o lado comprador (compradoras)" com o "?" e, para quem
    tem alçada, Aprovar e Recusar (com o "?" da recusa). Enquanto há
    pedido pendente, não se abre outro. Aprovado, a versão fica disponível
    às compradoras e a versão do data room já conta como aprovada para
    elas. Auditoria: `ebook.liberacao_pedida`, `_aprovada`, `_recusada`
    (com `alcada`), também no histórico do negócio. A aprovação do envio
    sem NDA em Pedidos inclui a compradora na lista e passa pela dupla
    checagem.
  * Versões que já existiam em 2026-12-07 ficaram com a lista atual como
    aprovada (ninguém perdeu acesso).
* **Templates** (tipicamente DOCX que depois viram PDF para assinatura)
  podem ser atrelados aos documentos padrão. Na versão 1, por
  **preenchimento de campos** (o sistema gera o DOCX preenchido; a edição
  acontece no Word).
* **Templates de documentos** (ADR-0027, construído em 2026-11-29; substitui
  a demonstração do item 13): modelos Word do tenant em Configurações ›
  Documentos › Templates, com tags `{{grupo.campo}}` de um catálogo
  fechado por destino. **Negócio** (ampliado em 2026-11-29 a partir de uma
  carta de intenções real): dados do negócio (etapa atual, situação,
  percentual adquirido, valor estimado), compradora escolhida e
  vendedora principal com CNPJ e endereço, listas de compradoras,
  vendedoras e sócios/representantes da vendedora (destinatários), preço
  e estrutura das condições da oferta escolhida (valuation, equity, à
  vista, parcelas em lista, retenção, earn-out, correção, condições
  precedentes, garantias, transição, exclusividade, não-concorrência,
  validade), valuation do negócio (ponderado e faixa), prazos
  (exclusividade, closing, prazo estimado), signatários de cada lado,
  assessores, contratos ligados, coordenadores, escritório e datas.
  **Contrato**: título, tipo, objeto, honorários, success fee, vigência,
  partes com CNPJ e endereço. Valores em reais e percentuais também por
  extenso (módulo único `src/config/extenso.ts`). O que quem gera não vê
  fica vazio (vendedora e nome interno só para o lado vendedor; condições
  só da oferta que a pessoa vê; endereços, sócios, cargos e e-mails só com
  "Empresas × ver"). RG nunca vira tag. **CPF** (ADR-0007, adendos de
  2026-12-02 e 2026-12-12): tag `cpf` nas listas de pessoas dos destinos
  Contrato, Negócio e Oferta (representantes das partes, sócios e
  signatários, também por posição, ex.: `{{socios.0.cpf}}`), nunca nos
  materiais para as compradoras; preenchido só para quem vê dado sensível
  (sem a permissão sai em branco e a tela avisa), cada geração audita
  "dados sensíveis vistos" de cada pessoa (sem o valor) e o documento
  gerado fica com acesso restrito a quem o gerou (no data room, nem a lista
  de acesso nem administradores o abrem, e o da oferta não é ligado a ela;
  as versões derivadas herdam a restrição). Listas por repetição
  (`{{#parcelas}}{{numero}}ª parcela: {{valor}}{{/parcelas}}`). Catálogo
  completo na ajuda da tela, com uma aba por destino e grupos por assunto.
  * **Envio em duas etapas:** nome, destino e arquivo (DOCX ou PDF até
    10 MB; PDF convertido em Word pelo servidor de edição, com aviso de
    revisar; sem servidor de edição, PDF recusado). Quem envia escolhe
    como propor as tags: **registro de base** (negócio ou contrato que já
    aparece preenchido: os valores dele no texto viram tags propostas) ou
    **genérico** (CNPJs, datas e valores em R$, cada um com a tag a
    escolher). A revisão lista cada valor, a tag (editável) e "Aplicar";
    só os confirmados são trocados, e o modelo só é gravado depois.
    Tags fora do catálogo são apontadas; tags mal montadas recusam o
    modelo.
  * **Análise por contexto e campos livres** (adendo de 2026-11-29): a
    análise acha valores e extensos, percentuais, prazos, datas, CNPJ, CEP,
    e-mails, empresas, endereço, apelidos, destinatários e assinaturas, com
    o trecho em volta e a tag sugerida; a troca é feita na posição de cada
    trecho. O que não existe no cadastro vira campo livre
    (`{{livre.nome}}`), pedido ao gerar com o exemplo do modelo; valor e
    percentual também por extenso. O registro da plataforma de
    assinatura vem ignorado. **Nenhum CPF ou RG real fica em template**
    (adendo de 2026-12-12 ao ADR-0007): todo CPF achado vem marcado para
    troca, com a tag de CPF do destino (no registro de base, a da pessoa
    reconhecida pelo CPF, comparado no servidor e só para quem vê dado
    sensível) ou "Apagar o trecho"; nos materiais e no RG, só apagar.
    "Salvar template" fica bloqueado (na tela e no servidor) enquanto houver
    CPF ou RG no texto, inclusive no Word que já chega com tags e na troca
    de destino.
  * **Destino Oferta e importação da carta** (adendo de 2026-11-30): a
    oferta guarda os termos da carta (prazos de negociação, renovação,
    exclusividade, confidencialidade e validade, data-alvo, prazo até o
    closing, não-concorrência, multas, prazos da retenção e do earn-out,
    apelidos e testemunhas), copiados para as condições e disponíveis como
    tags. "Gerar documento" na oferta usa os templates de destino Oferta
    (tags do negócio com as condições daquela oferta) e grava no data room
    com o acesso da oferta, ligado a ela. "Importar de documento" na aba de
    ofertas lê a carta (Word ou PDF), preenche a oferta para conferência e,
    ao salvar, cria a oferta e grava a carta no data room com o acesso dela.
  * **Tipos de template e uso nas telas** (adendo 2 de 2026-11-30): o
    destino é o tipo (Negócio, Oferta, Contrato e os quatro materiais); cada
    tela gera só com os templates do seu tipo, em PDF (sem edição) ou em
    Word (conferir no navegador e "Converter em PDF" depois). Materiais são
    sempre PDF (convertido); com Word, o Word fica ligado à versão e editar
    gera o PDF de novo. Teaser sem as tags que revelam a vendedora.
    "Gravar também como template" e "Transformar em template" criam
    templates a partir dos documentos das telas. Arquivos Word do contrato
    abrem no editor (salvar = nova versão). Qualquer Word do data room pode
    ser convertido em PDF (nova versão, mesma lista de acesso).
  * **Lista:** baixar, editar no navegador (salvar substitui o arquivo do
    modelo), renomear ou trocar o destino e excluir (com confirmação).
    Permissão "Cadastros gerais" (ver, criar, editar, excluir).
  * **Gerar de template:** no negócio (acima do data room; quem pode
    enviar documentos: escolhe o template e a etapa) e no contrato (nos
    arquivos, quem edita o contrato). O documento é preenchido só com o
    que quem gera vê e vai para o data room (lista de acesso: o lado de
    quem gera; antivírus, busca e anonimização de sempre; editável no
    navegador) ou para os arquivos do contrato. Tudo auditado
    (`template.*`), sem conteúdo. API: `GET /v1/templates?alvo=` e
    `POST /v1/templates/{id}/gerar`.
* **Lista de acesso por versão:** quem envia uma versão escolhe, por perfil
  e/ou usuário, quem pode **ver e baixar** aquela versão (regras em
  `perfis-e-permissoes.md`). Quem quiser alterar baixa, edita (ex.:
  comentários no Word) e envia nova versão ligada ao mesmo documento.
  Não há rascunho nem fluxo de "liberar": a versão final é enviada já com
  o acesso do lado comprador, quando for o caso.
* Versões listadas em ordem decrescente de data e hora.
* **Resumo do histórico de alterações** do documento (ver "Resumos
  automáticos").
* Sem marca d'água ou bloqueio de download: vale a permissão do usuário.
* O conjunto de documentos do deal, filtrado por permissão, funciona como
  **data room**.
* **Construído (item 11, primeira entrega, 2026-11-19):** aba Documentos
  no negócio (filtro por etapa; "Geral" = negócio todo), documento com
  versões (a mais recente primeiro), categoria (cadastro em Configurações),
  lista de acesso por versão (perfis e/ou pessoas, pré-marcada com o próprio
  lado ou com a versão anterior; quem enviou e administradores sempre veem),
  envio direto do navegador ao armazenamento com barra de progresso, até 200
  MB, tipo real e antivírus antes de liberar; download por link temporário,
  auditado; excluir versão em até 24 h se ninguém mais baixou (quem enviou ou
  o Coordenador). Cada etapa mostra "Documentos (n)", com link para a lista
  filtrada. Ainda não: baixar em ZIP (D6), comentários por versão (com a
  mensageria), pedidos de documentos (aguarda o recorte) e ligar documentos
  pelo cartão do kanban.
* **Quem vê, ajuste de 2026-11-19:** opção "Todos os participantes do negócio
  (os dois lados)", que vale também para quem entrar depois; atalhos Meu
  lado, Lado vendedor, Lado comprador e Limpar; **"Alterar quem vê"** numa
  versão já enviada (quem enviou ou administradores, com auditoria), que é
  como se libera um documento ao outro lado depois do envio. A lista mostra
  só participantes com usuário (contatos não acessam documentos).
* **Documentos por etapa** (pedido de 2026-11-19): cada etapa do negócio
  mostra e liga facilmente os documentos daquela etapa; uma tela lista
  todos os documentos do negócio com a etapa a que cada um está ligado
  (ou "geral", quando vale para o negócio todo).

### Tela do negócio (ajuste de 2026-11-23)

Mesmo agrupamento do painel do kanban, com **abas verticais em grupos**:
**Negócio** (Resumo, Etapas, Pessoas = empresas e participantes,
Exclusividade, Histórico), **Trabalho** (Atividade = tarefas e mensagens,
Documentos, Pedidos) e **Comercial** (Compradoras e ofertas, Condições da
oferta, Contratos). No topo, a linha das etapas, com um atalho só,
**Compradoras e ofertas**, embaixo da etapa de prospecção (as ofertas são
das compradoras: funil e ofertas ficam na mesma aba). Endereços antigos
(`?aba=tarefas`, `mensagens`, `empresas`, `participantes`, `funil`,
`ofertas`, `ebook`) continuam abrindo a aba nova que os reúne.

Ajustes de 2026-11-24:

* **Resumo** em modo consulta, o mesmo do painel do kanban (próximo passo,
  dados principais, valor estimado e o gráfico do funil); o formulário fica
  na aba **Dados gerais**.
* **Etapas** abre na **linha do tempo**; a lista vem depois, com o nome
  **Edição**. No **diagrama**, as subetapas aparecem em pílulas abaixo da
  etapa-mãe, com as datas realizadas (ou as previstas).
* **Compradoras e ofertas** (proposta "funil e materiais", decisões do
  responsável): o funil usa a largura toda da página e o padrão do kanban de
  negócios (ícone e contador nas colunas, faixa de cor no cartão, menu ⋮,
  arrastar com "Desfazer" em 4 s; escolher e descartar continuam pedindo
  confirmação). Antes de "Prospectada" há a coluna opcional **Preparação**
  (só o lado vendedor; pode ser recolhida), com os cartões dos teasers
  (e-book e OnePager): clicar abre a gaveta deles. Atalhos nos cabeçalhos:
  **Teasers** (Prospectada), **Completos** e **Registrar oferta** (NDA
  assinado), **Ofertas** e **Registrar oferta** (Proposta recebida). Os
  atalhos e os cartões abrem uma **gaveta à direita** (versões, comentários,
  aprovação, liberação e PDF dos materiais; ofertas; detalhe da compradora
  com observações, ofertas e histórico). Faixa amarela: compradora parada
  na mesma situação há mais de 30 dias. A aba **E-book** deixou de existir;
  do lado comprador (sem funil), os materiais liberados e as ofertas
  aparecem direto em Compradoras e ofertas.

### Kanban de deals

* **Construído (item 15, 2026-11-19):** Negócios → "Kanban" (ao lado de
  "Lista", com os mesmos filtros; padrão: só os em aberto). Coluna "A
  iniciar" + as etapas padrão ativas; cada negócio na coluna da etapa
  principal (etapa criada só no negócio conta pela etapa padrão anterior).
  Arrastar ou "Mover para" pede confirmação, conclui a etapa atual (ou a
  volta a não iniciada, se a nova estiver antes) e inicia a nova; só quem
  tem "Etapas × editar" no negócio. O cartão mostra vendedoras (se
  visíveis), coordenador, situação, etapas em paralelo e o funil por
  situação com o nome das compradoras (lado vendedor). Clicar abre um painel lateral com as etapas (editáveis)
  e os últimos eventos.
* **Visual (ajuste de 2026-11-19, modelo de kanban indicado pelo
  responsável):** colunas com ícone colorido, total e atrasados; busca no
  topo; cartão com faixa de cor pelo prazo estimado (fim previsto da etapa
  atual ou previsão de fechamento: em dia, atenção até 15 dias, próximo até
  7 dias, atrasado), progresso das etapas, fotos das pessoas e menu "⋮"
  (detalhes, tarefas, documentos, abrir, mover para); painel do cartão em
  abas (Resumo, Etapas, Empresas, Participantes, Tarefas, Documentos,
  Histórico). Quem vê só o codinome não vê as pessoas no cartão.
* **Pedido de 2026-11-19:** um kanban com todos os negócios que o usuário
  vê, colunas = etapas, com ações direto no cartão (editar a etapa, mover
  de etapa e, depois do data room, ligar documentos) sem abrir o negócio.
  As colunas são as etapas padrão do tenant; cada negócio fica na coluna da
  sua etapa principal (pela etapa padrão de origem).

* **Funil por etapa:** colunas = etapas do deal (configuráveis, com padrão
  igual às etapas padrão); cartões = deals.
* Deal com etapas em paralelo aparece só na **etapa principal** (a mais
  avançada), com indicador de outras etapas ativas; assim os KPIs não
  contam o mesmo deal duas vezes.
* **Visão em tabela** como alternativa.
* Kanban de tarefas gerais (fora de deal): backlog.

### Sigilo entre compradoras no data room (ajuste de 2026-11-19)

* **Acesso por perfil** vale só no grupo de quem enviou: lado vendedor, ou
  a equipe de uma compradora. Ex.: documento do lado vendedor liberado ao
  perfil "Advogado" não abre para o advogado da compradora; documento da
  equipe da Compradora A liberado a um perfil não abre para a Compradora B.
  Para liberar ao outro lado, escolhe-se a pessoa ou "Todos os
  participantes".
* Na lista "Quem pode ver", quem é do lado comprador só vê a própria equipe
  (e o lado vendedor, depois do NDA); "Meu lado" marca só a própria equipe.
* "Todos os participantes" continua abrindo para todos os que participam,
  inclusive todas as compradoras ativas (uso típico: QPA assinado), quando
  quem envia é do **lado vendedor**. Marcado por uma compradora (ajuste de
  2026-12-01), vale só para a equipe dela e o lado vendedor.
* **Acesso restrito do lado comprador** (2026-12-01): o comprador vê só o
  que a sua compradora enviou e o que o vendedor liberou explicitamente a
  ela (pessoa, "Todos os participantes" do vendedor ou aprovação do envio
  sem NDA em Pedidos); não inclui pessoas de outra compradora na lista de
  quem vê e não vê os nomes delas. Versão enviada por quem não participa
  (administrador) ou já saiu vale como do lado do contratante.

### Busca de documentos (item 35, construído em 2026-11-22; ADR-0022)

* **Onde:** caixa de busca do topo ("Buscar documentos: …", ou Enter quando
  nenhum item do menu combina), página **Buscar documentos** (geral, com
  filtro por negócio) e campo "Buscar nos documentos deste negócio" na aba
  Documentos.
* **Como acha:** pelo nome (parte do título ou do nome do arquivo) e pelo
  conteúdo (PDF com texto, Word, Excel, PowerPoint, CSV e TXT), sem
  diferença de acentos e entendendo plural; aspas para expressão exata e
  "ou" para alternativas. Mostra o trecho com o termo destacado.
* **Quem vê o quê:** só as versões que a pessoa vê na lista de documentos
  (mesmas regras: lista de acesso, perfil no grupo de quem enviou, todos os
  participantes, etapas da participação, administradores).
* **Texto:** extraído no servidor quando a versão fica disponível (depois do
  antivírus), até 50 MB por arquivo e 1 milhão de caracteres; imagens e PDFs
  escaneados passam por OCR local em segundo plano (ADR-0029: até 30
  páginas, 30 MB; texto guardado junto com o dos demais). Documentos enviados antes de 2026-11-22 só
  entram na busca por conteúdo se forem enviados de novo.
* **Auditoria:** cada busca registra só a quantidade de resultados, sem o
  termo (e o modo: palavra, assunto ou ambos).
* **Por assunto (ADR-0031, 2026-12-03):** a tela oferece "Por palavra", "Por
  assunto" e "Palavra e assunto". Por assunto acha pelo sentido, mesmo sem a
  palavra exata ("não concorrência" acha "a vendedora se obriga a não atuar
  no mesmo ramo"), e mostra o trecho mais parecido de cada documento. O texto
  da versão é dividido em trechos de ~650 caracteres e cada um vira um vetor
  (modelo local, nada sai do servidor), calculado em segundo plano depois
  que o texto fica pronto (até 400 trechos por versão); documentos antigos
  entram aos poucos. Mesmas regras de visibilidade da busca por palavra. Na
  API: `GET /v1/busca/documentos?modo=assunto|ambos`; no MCP: parâmetro
  `modo` de `buscar_documentos`.

### Tarefas e pendências

* **Construído (item 27, 2026-11-19):** aba Tarefas no negócio (filtros
  Abertas, Minhas, Todas e por etapa); título, descrição, etapa ou geral,
  prioridade, prazo, responsáveis (pessoas e/ou perfis), checklist e
  documentos do data room ligados; situação (T1) pelo responsável ou por
  quem edita tarefas na etapa; "concluída por" registrado (T3); atrasada
  destacada; cada etapa mostra "Tarefas (n abertas)". Lembretes no sino e
  por e-mail com antecedência configurável (padrão 2 dias e no dia) no bloco
  de prazos das Configurações (T4). Removido do negócio, a pessoa deixa de
  ser responsável (a tarefa fica "sem responsável").
* **Decidido em 2026-11-19:** a tarefa é vista pelo lado de quem a criou,
  pelos responsáveis e pelos administradores; responsável por perfil vale
  só para quem tem o perfil do mesmo lado da tarefa (o perfil "Advogado" do
  lado vendedor não inclui o advogado da compradora). No lado comprador, a
  tarefa é só da **equipe da compradora** de quem criou (ajuste de
  2026-11-19, sigilo entre compradoras): as outras compradoras não a veem,
  não aparecem na lista de responsáveis e não recebem lembretes por perfil.
  Ajuste de 2026-12-01: tarefa do lado comprador sem compradora não vale
  mais para todas as compradoras (só quem criou, responsáveis e lado
  vendedor); tarefa de quem não tem lado no negócio (administrador) fica
  com o lado do contratante; "Marcar como tarefa" grava o lado e a
  compradora do canal da mensagem; responsáveis de outra compradora não
  aparecem.
  Conversa da tarefa: na mensageria (link "Conversa"). Ainda não: tarefas
  automáticas (item 28, simulado).

* Campos: título, descrição, responsáveis, prazo, prioridade,
  etapa/subetapa, documentos ligados, checklist e comentários; atributos
  específicos de deal podem surgir depois.
* **Vários responsáveis:** usuários e/ou perfis.
* Criar, mover e concluir seguem as **permissões do deal**.
* **Tarefas automáticas** por gatilhos (a informar); gatilhos configuráveis
  pelo sistema são um cenário futuro.
* Dependência entre tarefas: não; dependência só entre **etapas** do deal.

### Tela principal

* **Construída (item 14, 2026-11-19, layout P1):** números (negócios em
  aberto, minhas tarefas abertas, atrasadas, prazos dos próximos 7 dias);
  três áreas lado a lado: Meus negócios (com a etapa), Últimas mensagens e
  alertas (por enquanto, os alertas do sino) e Prazos em linha do tempo
  (tarefas, fim da exclusividade para o lado vendedor e fim de acessos,
  próximos 30 dias); embaixo, negócios por etapa. Ainda não: as mensagens
  (mensageria) e o exemplo de demonstração (P2).

* **Topo:** gráficos e KPIs (deals por etapa, do usuário e gerais se tiver
  permissão; tarefas pendentes etc.).
* Minhas tarefas, tarefas que aguardam outros, prazos da semana, status de
  cada deal em que participo.
* **Bloco com as últimas mensagens** do usuário.
* **Painel de alertas de prazo** (decidido em 2026-11-19): prazos de
  participação (ex.: acesso do auditor), período de exclusividade (com
  linha do tempo para o lado vendedor) e demais prazos.

### Mensageria e avisos

* **Construído (item 16, 2026-11-19):** aba **Mensagens** no negócio (à
  esquerda as conversas: geral, cada etapa e os documentos e tarefas que já
  têm mensagens; à direita a conversa); link "Conversa" em cada versão de
  documento e em cada tarefa; ícone de mensagens no topo com as não lidas;
  página **Mensagens** (conversas dos últimos 30 dias); bloco de mensagens
  na tela principal; menções; "Marcar como tarefa"; resumo por e-mail.
  **Anexos** (2026-11-22): até 10 por mensagem, 200 MB cada, mesmos formatos
  e conferências do data room (tipo real e antivírus) antes de ir na
  mensagem; quem vê a mensagem baixa (auditado). **Transformar em
  documento** cria um documento do negócio na etapa da conversa pelo mesmo
  caminho de um envio ao data room (exige permissão de criar documento
  ali), visível de início só a quem transformou e aos administradores.
* **Canais (sigilo entre compradoras, regra adotada na construção):** cada
  conversa tem canais, porque as compradoras nunca veem umas às outras:
  * **Equipe do lado vendedor:** só o lado vendedor;
  * **Equipe de <compradora>:** só a compradora e quem trabalha para ela;
  * **Lado vendedor e <compradora>:** os dois, **depois do NDA** daquela
    compradora (antes disso, a conversa com ela fica fora do sistema).
  * Administradores do tenant veem todos os canais. Quem participa sem lado
    não conversa.
* **Menções (M1):** só se pode mencionar quem está no canal; a pessoa
  recebe aviso no sino e por e-mail **sem o texto** da mensagem (só quem
  abre a conversa lê).
* **Marcar como tarefa (M1):** cria uma tarefa sem responsável, na etapa da
  conversa, com o texto da mensagem; uma vez por mensagem.
* **Resumo por e-mail (M2):** "N mensagens novas em M negócios", sem o
  texto, no máximo uma vez a cada intervalo do tenant (Configurações ›
  Geral, padrão 1 hora); cada pessoa liga ou desliga o seu na página
  Mensagens. Verificação a cada 15 minutos (Inngest).
* **Enviar também por e-mail (construído em 2026-11-30):** opção ao
  escrever que manda aos participantes daquela conversa e canal (os que a
  veem, com o mesmo sigilo entre lados e compradoras) um e-mail **só com o
  aviso**: quem escreveu, o negócio (número + codinome), a conversa e o
  link direto; o texto fica no sistema. Exige a permissão própria
  "Mensagens × enviar por e-mail", somada às regras de quem escreve. Não vai
  para quem desligou os e-mails de mensagens (página Mensagens) nem para
  vínculos revogados. Envio em lote em segundo plano (Inngest, só
  identificadores; se o Inngest estiver fora do ar, sai na hora). Auditado
  sem o texto, só com o número de destinatários.
* **Imutáveis no banco:** a aplicação só tem permissão de incluir mensagens
  e de ligá-las a uma tarefa (nada de editar ou apagar).
* **Exclusão do negócio:** só sem documentos, tarefas e mensagens (passou a
  ser verificado); com eles, só encerrar. Na tela, abre uma janela do
  sistema (não a caixinha do navegador) e o botão "Excluir definitivamente"
  só é liberado depois de digitar o codinome do negócio (sem diferença de
  maiúsculas); a confirmação recente ("Confirme que é você") continua
  valendo (2026-12-23).
* **Volta do editor de Word:** depois de "Editar no navegador", ao voltar
  para a aba de Documentos a lista se atualiza sozinha na hora e a cada 5
  segundos por até 1 minuto, para a versão nova aparecer sem recarregar a
  página; sem edição aberta, nada é consultado (2026-12-23).
* **Conversas** em deal, etapa, documento (versão) e tarefa, visíveis a
  todos que têm acesso àquele item. **Sem conversa privada** entre duas
  pessoas.
* **Anexos** ficam na conversa; botão para transformá-los em documento do
  deal.
* Mensagens **não podem ser editadas nem apagadas** (correção por nova
  mensagem).
* **Sem tempo real:** atualização ao recarregar ou em poucos segundos.
* **Menções** (`@pessoa`) e **marcar mensagem como tarefa**: na V1 (M1).
* Mensagens entram na **exportação do deal** e na **retenção de 10 anos**.
* **Configuração do tenant** (administradores): avisos por e-mail, sistema
  ou ambos; antecedência dos lembretes de prazo.
* **E-mails do escritório** (ADR-0032, 2026-12-07): Configurações → E-mails,
  abas **Modelos** e **Envio e remetente**. Em Modelos, cada e-mail tem a
  prévia e "Personalizar": introdução (depois da saudação, até 600
  caracteres) e assinatura (no fim, até 400), só texto, até 8 linhas; o
  resto do e-mail (assunto, texto, botão, link, códigos) fica fixo; "Voltar
  ao padrão" apaga. Em Envio: o serviço do ambiente, o remetente atual e o
  **remetente com o domínio do escritório** (endereço, domínio, nome),
  com a tabela de registros DNS para copiar, a ajuda passo a passo e
  "Verificar agora"; até a verificação, sai o remetente da plataforma.
  Domínio de e-mail pessoal e o da plataforma são recusados. Só
  administradores; configurar e remover pedem "Confirme que é você"; tudo
  auditado sem o texto (`email.*`).
* **Índice dos avisos** (a regra de cada um fica na seção da área):
  * Negócio (inclusão, remoção, situação, etapa, prazos): "Deal (Negócio)".
  * Documento novo e liberação ao lado comprador: "Documentos".
  * E-book e OnePager liberados: "E-book e OnePager".
  * Mensagens, menções e resumo: esta seção.
  * Envio para fora: "Envio para fora do sistema".
  * Imagem ou escaneado que cita clientes: "Anonimização de clientes".
* Ícone de mensagens no topo do sistema.

### Resumos automáticos

* **Construído (item 31, 2026-11-22), local e sem IA:** resumo das
  mensagens não lidas no topo da página Mensagens (quantas, de quantas
  pessoas, em quantos negócios, desde quando, quantas mencionam você e até 3
  trechos, primeiro as menções); resumo do histórico ao abrir um documento
  (versões e período, quem enviou, o que a última versão mudou em relação à
  anterior: linhas novas e retiradas e em quais cláusulas, seções ou itens
  numerados, e quantos comentários). Também na API (`/v1/resumos/…`).
  Comparação pelo texto extraído (ADR-0022); sem texto, sem a parte das
  mudanças.
* Resumo das mensagens não lidas ou recentes.
* Resumo do histórico de alterações de um documento.
* **Desenvolvimento e demonstração: resumo local real, sem IA**, gerado por
  regras no nosso servidor (nada sai do ambiente). Exemplos: "12 mensagens
  não lidas de 4 pessoas desde ontem; você foi mencionado 2 vezes; trechos
  mais relevantes: …"; "3 versões em 10 dias; a v3 alterou as seções 4 e 7;
  comentários de 2 pessoas".
* **Produção:** manter o resumo local ou adotar IA (provedor e
  confidencialidade a decidir; ver `pendencias.md`). A troca é feita no
  módulo de resumo, sem mudar as telas.

### Pedidos de documentos (construído em 2026-11-23)

Aba **Pedidos** no negócio, sem recortes da proposta acima:

* **Pedido:** número no negócio, título, compradora (ou nenhuma = pedido
  interno do lado vendedor), empresa e pessoas do solicitante, data,
  data-base, períodos de revisão, amostragem e descrição. Rodada 1 "Lista
  inicial" criada junto; outras rodadas a qualquer momento.
* **Item:** assunto (livre, com sugestões), código, grupo, subgrupo,
  prioridade (escala do tenant em Configurações › Prioridades dos pedidos),
  descrição, formato, tipo (documento ou pergunta), data do pedido,
  observação do solicitante; resposta, onde obter (com o catálogo),
  responsável do lado vendedor, departamento e data de entrega (preenchida
  sozinha na primeira vez que o item fica entregue ou aprovado).
* **Situação por período** (ou única, sem períodos); a situação geral é
  derivada: não aplicável se todos forem; aprovado se todos os aplicáveis;
  entregue se todos entregues ou aprovados; em análise se nada pendente e
  algo em análise; parcial se algo andou; senão pendente. **Dias em
  aberto** = do pedido à entrega (ou hoje).
* **Data room:** cada item liga documentos (só os que a pessoa vê).
* **Conversa por item** na mensageria (alvo "item de pedido", com os canais
  de cada lado).
* **Painel** situação × assunto, com a parte atendida.
* **Importar planilha** (XLSX): cada aba vira assunto; o cabeçalho é achado
  sozinho; colunas de ano ou "Data-base" viram períodos; aba sem cabeçalho
  de itens é ignorada; linha só com código vira o grupo dos itens
  seguintes; itens já existentes (mesmo assunto e código) não se repetem;
  primeiro se confere, depois se importa (rodada existente ou nova).
* **Exportar** a lista respondida no formato do solicitante: as colunas
  dele (com situação, resposta, entrega e períodos atualizados) e as
  nossas no fim, mais a aba "Painel". Auditado.
* **Rediligência:** novo pedido a partir de um pedido de outro negócio da
  mesma vendedora (lado vendedor): copia itens e respostas; situações
  voltam a pendente; a resposta registra os documentos que atendiam o item
  antes (os arquivos ficam no outro negócio e precisam ser enviados de novo).
* **Catálogo "onde obter"** em Configurações (padrão com 15 certidões e
  documentos comuns, links oficiais a conferir de vez em quando).
* API: `/v1/negocios/{id}/pedidos`, `/v1/pedidos/{id}`, inclusão de item e
  mudança de situação.
* **Antes da Diligência e sem NDA (2026-11-26):** pedidos podem ser feitos
  em qualquer etapa, por qualquer compradora do negócio. Enquanto a
  compradora não assinou o NDA (situação no funil antes de "NDA"), só
  documentos de **categorias marcadas "Pode ir sem NDA"** (Configurações ›
  Categorias de documentos) podem ser ligados aos itens do pedido dela, e
  cada ligação fica **aguardando o Coordenador do negócio** (ou um
  administrador). Antes da aprovação, o lado comprador não vê a ligação; ao
  aprovar, as pessoas daquela compradora passam a ver a versão atual do
  documento no data room. Ligar e aprovar ficam na auditoria.

### Tarefas gerais (construído em 2026-11-27)

* Tarefas **fora de negócio**, num quadro (kanban) em Tarefas › "Quadro de
  tarefas gerais", com as colunas **A fazer → Em andamento → Aguardando
  terceiros → Concluído**. Arrastar o cartão ou usar "Mover para" muda a
  coluna; clicar abre a edição (título, descrição, prioridade, prazo e um
  responsável do escritório).
* Qualquer pessoa do escritório cria. **Veem e mexem** quem criou, o
  responsável e os administradores; **exclui** só quem criou (ou um
  administrador). Criar, editar, mover e excluir ficam na auditoria.
* Tabela própria (`tarefa_geral`), separada das tarefas de negócio, que
  continuam com as regras de lado e compradora.

### E-book e OnePager montados no sistema (construído em 2026-11-29)

* Na nova versão de um material, o conteúdo pode ser **montado no sistema**,
  **enviado como PDF pronto** ou (demonstração) o PDF de exemplo.
* **Montar no sistema:** começa com as seções da **última versão montada**
  daquele material ou, na primeira vez, com a **estrutura padrão** (teaser sem
  estrutura societária; OnePager com sumário, tese e próximos passos) e
  textos iniciais do negócio (capa com o codinome, aviso legal, tipo de
  operação). O teaser nunca leva o nome real da vendedora. As seções podem
  ser editadas, incluídas, removidas e reordenadas.
* Com "incluir os números do valuation", escolhe-se um **valuation real do
  negócio que a pessoa vê**; o PDF leva o ponderado e a faixa dele.
* O servidor gera o PDF (cabeçalho com o nome do escritório ou da
  identidade escolhida) e a versão segue o fluxo de sempre: revisão,
  comentários, aprovação e liberação no data room. As seções ficam gravadas
  na versão para a próxima começar delas.
* **OnePager a partir do e-book (construído em 2026-11-30):** no OnePager,
  "Gerar a partir do e-book" propõe as seções (sumário, tese e próximos
  passos) com um resumo da **última versão montada** do e-book
  correspondente (teaser → OnePager teaser; completo → OnePager completo),
  pelo módulo único de resumos, **local e sem IA** (primeiras frases das
  seções de cada tema; capa, aviso legal, agenda e estrutura societária
  ficam fora). A proposta só preenche o montador: a pessoa revisa antes de
  criar a versão. No teaser, o nome real das vendedoras (razão social, nome
  fantasia, com ou sem "Ltda"/"S.A.") é trocado pelo codinome.
* **"Gerar com IA" no OnePager teaser (construído em 2026-12-01; etapa 1,5,
  adendo ao ADR-0023):** ao lado da proposta local, só no OnePager
  **teaser**, só com a IA ligada no escritório e a chave configurada, e só
  para quem pode criar versões. Pede confirmação com o aviso do que sai. O
  texto da última versão do e-book teaser vai à IA com a vendedora pelo
  codinome, as outras empresas, compradoras e pessoas do negócio como
  apelidos ("[Empresa 1]"), os clientes da anonimização pelo código
  (C00001) e CPF, CNPJ, e-mail e telefone mascarados; os apelidos voltam aos
  nomes na proposta (`onepager-ia.ts`). A proposta preenche o montador
  como a local e é sempre revisada. Se a IA não puder ou falhar, vem a
  proposta local com o motivo. Conta no limite diário de usos da IA;
  auditoria `ebook.onepager_proposto` com motor e modelo, sem o texto.
* **Consumo da IA (construído em 2026-12-01):** cada uso da IA paga
  (pergunta ao sistema, OnePager com IA) grava em `uso_da_ia` os tokens
  devolvidos pela API, a funcionalidade, o modelo e quem usou, sem
  conteúdo. Ícone de consumo ao lado da ajuda no "Pergunte ao sistema", no
  "Gerar com IA" e em Configurações → IA: o administrador vê usos, tokens
  e custo estimado (US$, tabela `src/config/precos-da-ia.ts`) de hoje e do
  mês, o limite diário e o modelo; os demais, só quantos usos restam hoje.
  O limite diário (`IA_LIMITE_DIARIO`) conta todos os usos do escritório.

### MCP e busca do cabeçalho (construído em 2026-11-29)

* **Servidor MCP** só de leitura em `/api/mcp` de cada escritório (JSON-RPC
  sobre HTTP): 13 consultas sobre os mesmos serviços da API v1 (negócios,
  etapas, tarefas, documentos e busca, pedidos, ofertas, empresas, pessoas).
  Entra com chave de API ou com o login da própria pessoa por OAuth
  (ADR-0028; nunca o cookie das telas); valem as permissões do perfil da
  chave ou da pessoa que autorizou e o sigilo entre lados e compradoras;
  cada consulta é auditada ("Consulta por assistente de IA (MCP)").
* **Conectar (construído em 2026-11-30):** claude.ai, ChatGPT e o modo de
  voz do app do Claude pelo login da pessoa (OAuth), com tela "Autorizar
  conexão"; Claude Code e Claude Desktop pela chave (ou OAuth no Claude
  Code). Guia em Configurações › APIs e IA › IA e MCP. Conexões
  autorizadas: a pessoa vê e revoga em Minha conta; o administrador, as do
  tenant em IA e MCP. Regras em autenticacao-e-sessao.md.
* **Ctrl K:** além de páginas e ações, acha até 5 negócios, 5 empresas e 5
  pessoas pelo termo, só entre o que a pessoa vê nas listas.

### Notas internas do negócio (construído em 2026-11-29: áreas restritas)

* Aba **Notas internas** no grupo Trabalho: anotações de um lado do negócio.
  Cada nota é vista só pelo lado de quem criou (lado vendedor, ou a equipe da
  compradora dele); quem cria pode restringir a pessoas escolhidas desse
  lado. Quem criou e os administradores sempre veem; só eles editam e
  excluem. A outra parte nunca vê. Auditado, sem o texto.

### Envio para fora do sistema (construído em 2026-12-02)

Manda versões do data room (e-book e OnePager também são versões do data
room) a quem não usa o sistema, **por link com prazo** (decisão do responsável
em 2026-12-02, alternativa A; a B, anexo no e-mail, ficou no backlog).

* **Quem monta:** quem tem "Documentos × enviar para fora" e está do lado
  vendedor. Escolhe as versões, o destinatário (nome e e-mail), uma mensagem
  curta e o prazo (padrão 7 dias, máximo 30, contado da aprovação). Só entram
  versões "Disponíveis" (antivírus) que a pessoa vê (lista de acesso),
  pode baixar e pode enviar para fora na etapa do documento; e-book e OnePager
  só depois de liberados e para quem pode liberar. Negócio concluído ou
  encerrado não cria envio.
* **Pedidos de documentos (desde 2026-12-08):** o envio também pode levar
  pedidos de documentos do negócio, como a **planilha respondida** (a mesma
  de "Exportar"), para quem vê o pedido e tem "Pedidos × baixar". A
  planilha é gerada **ao montar o envio** e guardada: o coordenador aprova
  exatamente o arquivo que sai, e mudanças no pedido depois disso não entram
  nesse envio (para mandar a versão nova, monta-se outro envio). Os
  documentos ligados aos itens do pedido não vão junto: cada um entra no
  envio como versão do data room.
* **Aprovação:** o envio nasce "Aguardando aprovação" e os coordenadores do
  vendedor são avisados no sino e por e-mail (desde 2026-12-07; o e-mail
  não traz o nome dos documentos nem o destinatário). Aprova (ou recusa) um Coordenador do negócio
  do lado vendedor ou administrador; quem montou não aprova o próprio envio,
  salvo administrador. Ao aprovar, os arquivos precisam continuar disponíveis.
* **O que sai:** e-mail com o link (`/e/<token>` no endereço do tenant), a
  mensagem de quem montou e a validade; **nenhum arquivo anexado**, nem o
  nome dos arquivos. Sem e-mail entregue, o envio volta a "aguardando".
* **Página pública (sem login):** pede um código de 6 dígitos mandado ao
  mesmo e-mail (validade de 10 minutos, uso único); com o código certo abre uma
  sessão de 30 minutos (cookie httpOnly restrito ao link) e lista os arquivos
  para baixar. Limites (`limite-de-uso.ts`): 5 erros de código por 15 minutos
  por envio (e 20 por IP) e 5 pedidos de código por hora por envio (e 20 por
  IP). Link inexistente, expirado ou revogado mostra a mesma mensagem. A página
  mostra só o nome do escritório, a mensagem e os arquivos (nunca o negócio, as
  empresas nem outras pessoas), sem cache, sem referenciador e sem indexação,
  além dos cabeçalhos de segurança de toda página.
* **Segurança dos dados:** token do link, código e sessão guardados só como
  hash; cada download exige arquivo ainda "Disponível" na hora. O e-mail e o
  nome do destinatário são dados pessoais (`dados-pessoais.md`).
* **Situações:** aguardando aprovação, enviado, expirado (pela data), revogado
  e recusado. **Revogar** a qualquer momento (quem montou, coordenador do
  vendedor ou administrador): o link e a sessão deixam de valer na hora.
* **Registro:** cada download guarda data e item (sem IP nem dado de quem
  baixou); toda ação (montar, aprovar, recusar, revogar, código enviado,
  errado ou bloqueado, acesso liberado, download) é auditada, sem e-mail nem
  nome do destinatário.
* **Telas:** aba "Envios externos" no negócio (lista com situação, downloads
  e as ações Aprovar, Recusar e Revogar) e "Enviar para fora" no data room
  (com os documentos marcados) e no menu da gaveta de materiais, que abrem o
  formulário já com a seleção.

## Pendências de domínio

* Gatilhos de tarefas automáticas (a informar).

## Decisões do questionário de pendências (2026-11-19)

Respostas completas em `perguntas-pendentes.md` (as sugestões marcadas "OK"
valem como regra). Ajustes e acréscimos do responsável:

* **Pedido de documentos (D4):** entidade própria **Pedido** (número, data,
  descrição, quem pediu), com **itens**; é comum o pedido chegar como
  planilha com várias abas (uma por assunto) e muitas linhas. Em cada item,
  o pedinte informa ao menos número, tipo de documento, documento,
  observações e situação; a vendedora responde com observação, onde obter o
  documento e onde ele está no data room. Importação da planilha do pedido.
* **Onde obter cada documento (D4):** catálogo de documentos comuns em M&A
  com a fonte (órgão, site, gratuito ou pago), para ajudar a vendedora a
  buscar. O responsável pode enviar uma planilha-base.
* **Prazos configuráveis (T5, M2):** um bloco **"Prazos de notificações e
  tarefas"** nas Configurações gerais reúne todos os prazos (avisos da
  exclusividade, lembretes de tarefa, dias sem envio de documento,
  intervalo do resumo de mensagens por e-mail, padrão 1 hora).
* **Contratos (C1, C3, C4):** contratante e contratada podem ser **mais de
  uma empresa**; registrar se os honorários fixos (retainer) são
  **descontados do success fee**. Na V1, botão para **enviar ao financeiro**
  da empresa os dados para nota fiscal e cobrança (contatos e dados na aba
  de dados bancários ou numa aba própria). Geração de documentos do
  processo, como o anexo de assessores do QPA, a partir dos cadastros.
* **Ofertas (O1):** campos a mais: garantias da compradora, garantias da
  vendedora, índice e condições de correção das parcelas a prazo,
  condições de transição, período de exclusividade proposto, período de
  não concorrência (no-compete) e observações gerais.
* **Tarefa automática "Enviar checklist de diligência" (T5):** vai para o
  **lado comprador** (equipe da compradora escolhida: auditoria e advogados),
  que normalmente manda a lista de pedidos.
* **Anonimização (X6):** o arquivo original fica intacto para quem tem
  acesso a ele.

### Pedido de documentos: estrutura observada em listas reais (2026-11-19)

Proposta para os itens 11 e 12, a partir de duas listas reais de
diligência enviadas pelo responsável (uma contábil/fiscal/trabalhista e
uma jurídica). Só a estrutura; nenhum dado do caso.

* **Pedido** (a lista de um solicitante, ex.: auditoria contábil ou
  advogados da compradora): número, solicitante (empresa e pessoas), data,
  **data-base** e **períodos de revisão** (ex.: exercícios 2020–2024 e a
  data-base), meses de amostragem, descrição.
* **Rodadas:** o mesmo pedido recebe listas complementares ao longo do
  tempo (ex.: "lista inicial", "complementar 1"); cada item registra a
  rodada em que entrou.
* **Assuntos** (as abas da planilha): Geral/Societário, Contábil, Fiscal,
  Trabalhista/Folha, Certidões, Contratos, Propriedade intelectual,
  Contencioso, Imobiliário, Ambiental, Seguros, Regulatório,
  Concorrencial, Questionário (perguntas).
* **Item:** código hierárquico (ex.: "B1.03", "3.1.2"), grupo e subgrupo,
  **prioridade** (escala do tenant, ex.: Imediata, Alta, Média, Baixa),
  descrição, **formato esperado** (PDF, XLSX, TXT…), **tipo** (documento
  ou pergunta), data do pedido, **dias em aberto**, data de entrega,
  departamento e **responsável do lado vendedor**.
* **Situação por período:** quando o pedido cobre vários exercícios, cada
  item tem situação **por período** (ex.: 2024 entregue, 2023 pendente,
  2020 não aplicável); situações: Pendente, Parcialmente pendente,
  Entregue/Disponibilizado, Em análise, Aprovado, Não aplicável.
* **Conversa por item:** comentários datados, alternando solicitante e
  vendedora, ao longo das rodadas (é o que hoje vira várias colunas
  "Comentários de X em dd/mm"); entra na mensageria por item.
* **Ligação com o data room:** cada item aponta para os documentos (e
  pastas) que o atendem; um documento pode atender vários itens.
* **Painel do pedido** (a "capa"): totais por situação × assunto.
* **Importar e exportar a planilha** no formato do solicitante (as abas e
  colunas dele), para devolver a lista respondida sem retrabalho.
* **Rediligência:** começar um pedido a partir de um pedido anterior (de
  outro negócio da mesma vendedora), reaproveitando itens, respostas e
  documentos ainda válidos.
* **Catálogo "onde obter":** documentos comuns (sobretudo certidões) com
  órgão emissor, link oficial, abrangência (federal, estadual por UF,
  municipal) e se é gratuito ou pago (ex.: Junta Comercial).
