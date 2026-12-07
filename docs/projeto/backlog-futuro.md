# MNA: backlog (versão 7 do arquivo, 2026-12-07)

Checklist do que ficou fora da versão 1. Todo item declarado "fora da
versão 1" é anotado aqui. A ordem é a de trabalho:

1. **Testar primeiro:** o que já foi construído e falta conferir na tela.
2. **Versão cliente:** o que vai para os primeiros clientes pagantes,
   dividido por esforço.
3. **Versão futura:** depois dos primeiros clientes.

No fim ficam as decisões a implementar, as dúvidas e o registro do que foi
concluído. As versões anteriores deste arquivo ficam no histórico do git.

Esforço estimado na escala do `escopo-v1.md`: **P** (pequeno), **M**
(médio) e **G** (grande). Entre colchetes, o assunto.

## 1. Testar primeiro

Lista acumulada de 30/11 a 04/12, revista em 07/12 (saíram os itens já
aprovados: painel, bandeirinhas, teasers, segurança na tela, apurações e
titular LGPD). O passo a passo de cada bloco, com as caixas para marcar,
está em `testes-manuais-2026-12.md`. Use o escritório fictício "exemplo"
(`demo@exemplo.test`) para tudo o que não for só o lado vendedor.

1. **Telas e textos:** "?" de "Encerrar acessos externos" (Negócio →
   Dados gerais, só administrador do escritório); Sobre → Funcionalidades.
2. **E-book e OnePager.**
3. **Valuation.**
4. **Login Google e Microsoft.**
5. **Templates:** CPF nos templates de contrato; endereços nas tags.
6. **Cadastro por documento:** DOCX, imagem e escaneado; "Ler com IA".
7. **Mensagem por e-mail:** marcar no perfil e conferir o aviso no Mailpit,
   sem o texto da mensagem.
8. **Pergunte ao sistema:** resposta local primeiro, "Melhorar resposta com
   IA", ícone de consumo e "Gerar com IA" no OnePager teaser.
9. **Lado comprador (sigilo):** duas compradoras fictícias não veem nada
   uma da outra; o comprador não vê dados internos do vendedor.
10. **Novidades de 02/12:** auditoria legível; selo do template; OCR no
    data room; envio para fora com código; "Confirme que é você";
    templates nas etapas.
11. **Novidades de 03 e 04/12:** console → Inteligência artificial (modelo,
    limite, exceção por escritório, consumo e links do provedor); limite
    diário; as duas chaves da leitura por IA; busca por assunto.
12. **Revisão manual de segurança** (no lugar do Strix): isolamento entre
    escritórios, IDOR, permissões, data room, máscara de dados pessoais e
    MCP.

Antes do bloco 10, marque à mão nos perfis do BT e do "exemplo" a ação
"Documentos × enviar para fora".

## 2. Versão cliente

### Para colocar no ar (configuração, sem código)

- [ ] [IA] Configurar `ANTHROPIC_API_KEY` (chave paga da Anthropic) no
      ambiente do cliente e assinar o contrato de tratamento de dados com o
      provedor antes de ligar a IA para clientes (ADR-0023, regra 13).
      Modelo e limite diário ficam no console (Inteligência artificial);
      `IA_MODELO` e `IA_LIMITE_DIARIO` no ambiente são só reserva.
- [ ] [IA, ADR-0030] Leitura por IA no cadastro para clientes: marcar no
      console "Contrato de tratamento de dados com o provedor assinado" de
      cada escritório só depois do contrato e da revisão jurídica.
- [ ] [Busca, ADR-0031] Produção: pgvector 0.8 ou mais novo no Neon e o
      modelo de embeddings incluído no build (ou num servidor próprio).
- [ ] [Assinatura] Plano com API na ZapSign para o ambiente de produção e
      token de produção em Configurações → Assinatura Eletrônica de cada
      escritório (ADR-0024); cadastrar o endereço do aviso automático.
- [ ] [Acesso] Criar os aplicativos no Google Cloud e no Microsoft Entra
      para o login social (já construído; passo a passo em
      autenticacao-e-sessao.md) e pôr as variáveis no ambiente.
- [ ] [Documentos] Servidor do editor de DOCX (OnlyOffice) em produção:
      servidor dedicado na mesma região dos dados, `EDITOR_DOCX_*` no
      ambiente e licença paga se passar do limite de edições simultâneas
      da edição gratuita (ADR-0026).

### Esforço P

- [ ] [E-mail] **Prévia antes de enviar** (pedido de 2026-12-07): janela
      com remetente, destinatários, cópia, cópia oculta, anexos e texto
      antes de todo envio que parte de uma pessoa (mensagem com e-mail,
      convite, envio para fora, aviso ao financeiro). Os automáticos (link
      de acesso, código, recuperação de senha, resumos e avisos diários)
      não têm quem confirme: decidir se ganham uma página de modelos para
      o administrador ver. **Exige decisão** (alternativas apresentadas em
      2026-12-07). Esforço M.
- [ ] [Documentos] OCR também em DOCX/PPTX que têm texto **e** imagens
      (hoje só lê as imagens quando o arquivo não tem texto nenhum) e em
      imagens EMF/WMF/TIFF; reler os DOCX já enviados antes de 07/12.
- [ ] [Qualidade] Teste que confere se as chaves de erro devolvidas pelos
      serviços (`erro: "..."`) existem no arquivo de mensagens (em
      07/12 achamos `negocios.erros.fechado`, que não existia).

- [ ] [Segurança] **Strix (simulação de ataque): retomar depois** (decisão
      de 2026-12-04, opção 3). A skill `simular-ataque` está pronta: o
      raciocínio estendido fica desligado e o Strix recebe a sessão pronta do
      usuário fictício (`pnpm sessao:teste`). Resultado das rodadas de
      2026-12-04 (relatório em `docs/seguranca/strix-2026-12-04.md`):
      - a rodada curta (US$ 1,39) não conseguiu entrar e testou só a parte
        pública;
      - a rodada completa e logada (US$ 2,02) foi barrada pelos filtros de
        segurança da Anthropic ("Cyber safeguards"), sem achados.

      Para retomar, há dois caminhos, ambos decisão do responsável:
      inscrever-se no **Cyber Verification Program** da Anthropic
      (gratuito, com aprovação) ou usar outro provedor de IA no Strix (outra
      conta, chave e contrato). Até lá vale a revisão manual (bloco 11 do
      roteiro). As rodadas deixaram 3 tarefas de teste com título "zz" no
      tenant "exemplo".
- [ ] [Segurança] Observações do Strix, sem login:
      - desligar o cabeçalho `X-Powered-By: Next.js` (`poweredByHeader:
        false` no `next.config.ts`);
      - conferir num build de produção (`pnpm build && pnpm start`) que o
        erro 500 não mostra stack trace (S1) e que o cabeçalho
        `x-middleware-rewrite` não expõe a rota interna (S6);
      - avaliar exigir login para `/api/docs` e `/api/openapi.json` em
        produção (S7).
- [ ] [Busca, ADR-0031] Decidir o modelo da busca por assunto: o atual
      (e5-small) acertou 4 de 6 numa amostra pequena; o e5-base acertaria
      6 de 6, mas exige vetores maiores (`vector(768)`), migração e
      reindexação. Depois, apagar de `.cache/modelos` o que não for usado
      (~480 MB hoje).
- [ ] [IA] Conferir o link "Uso e custo no painel do provedor" do console
      (`platform.claude.com/usage`, ainda não verificado).
- [ ] [Segurança] Pendências da revisão de 2026-12
      (`docs/seguranca/revisao-2026-12.md`), a decidir: registro aberto de
      apps OAuth com nome livre (M2, risco de phishing na tela de
      autorização); descoberta de conta pelo tempo de resposta (B4); textos
      livres da outra parte chegando à IA pelo MCP (B5). Restos técnicos:
      segredo separado do OnlyOffice e validade do aviso de salvar (B1);
      conferir tenant nos demais ids vindos do cliente (B2); POST
      pré-assinado com limite de tamanho e limpeza dos `.envio` (A2);
      extração de texto no Inngest (A3); nonce na CSP e cabeçalhos em
      `/api/auth` e `/api/mcp` (M1).
- [ ] [Produção - Piloto] Programar antes de dados reais: AWS KMS para a
      chave-mestra, antivírus real (GuardDuty), e-mail com autenticação
      (SES/Resend), envio de anexos acima de ~4,5 MB direto ao
      armazenamento; ver `producao.md`.
- [ ] [Testes] Ajustar o teste de navegador `e2e/console-e-tenant.spec.ts`:
      "Salvar permissões" e "Excluir perfil" agora abrem o "Confirme que é
      você" (2026-12-02).
- [ ] [Acesso] Ações novas nos perfis dos escritórios que já existem:
      "Documentos × enviar para fora" e "Empresas e pessoas × atender
      titular (LGPD)" não entram sozinhas nos perfis antigos; hoje o
      administrador marca à mão. Avaliar marcar no perfil Coordenador pelo
      `tenants:completar-padrao`.
- [ ] [Acesso] "Confirme que é você" para quem entra só com Google ou
      Microsoft (sem senha nem 2FA): hoje a tela pede para cadastrar uma
      passkey ou um autenticador; avaliar confirmar entrando de novo pelo
      provedor.

### Esforço M

- [ ] [Segurança] **Passkey ou autenticador obrigatório para todos + lista
      de IPs opcional por escritório** (pedido de 2026-12-07: anotar, não
      implementar agora). Hoje o segundo fator é obrigatório só para
      administradores; passa a valer para todos os usuários (passkey ou
      código do autenticador), de modo que uma senha vazada sozinha não
      basta para entrar. Além disso, cada escritório pode cadastrar, em
      Configurações, os IPs do escritório e da VPN dele: a equipe interna
      só entra a partir desses endereços, enquanto compradores, assessores
      e convidados continuam entrando de qualquer lugar (com o segundo
      fator). Sem lista cadastrada, nada muda. Exige ADR antes de começar
      (substitui as alternativas VPN e zero trust da dúvida de 2026-12-07).

- [ ] [Valuation] **Tabela de beta e prêmios também por escritório**
      (decisão de 2026-12-01: opção C; prevista para a semana de
      2026-12-07). A tabela da RGRUBER no console continua sendo o padrão;
      cada escritório pode ter a sua em Configurações → Valuation (com
      atalho na aba WACC do valuation), que vale no lugar da padrão número
      a número. Permissão nova "Valuation × referências de mercado". No
      WACC, cada número sugerido mostra a fonte ("RGRUBER" ou "do
      escritório") e a data. Alternativas descartadas: só no console (A) e
      só por escritório (B).
- [ ] [Primeiro acesso] **Tour guiado no primeiro acesso:** balões em
      passos ("Passo 1 de 7"), com título, explicação curta, "Próximo" e
      "Pular tour", apontando as áreas principais (painel, menu, negócios,
      documentos, mensagens). Aparece uma vez por pessoa; "Ver o tour de
      novo" nas preferências da conta o reapresenta. **Protótipo pronto**
      (`docs/design/tour-guiado-v1.html` e `.pdf`, 2026-12-02), com 14
      perguntas abertas; implementar só depois da aprovação.
- [ ] [Materiais] **Envio para fora, o que sobrou:** o envio por link com
      prazo já cobre versões do data room, e-book e OnePager (concluído em
      2026-12-02). Faltam o **pedido de documentos** (planilha respondida) como
      item do envio, o envio por **anexo no e-mail** (alternativa B, não
      escolhida) e o aviso por e-mail ao aprovador (hoje só o sino).
- [ ] [OCR, ADR-0029] **Anonimização de imagens e PDFs escaneados:** hoje o
      sistema só detecta nomes de clientes depois do OCR e avisa quem
      enviou; falta gerar a imagem anonimizada (cobrir os nomes no arquivo)
      e, de preferência, segurar a versão até a decisão (hoje a imagem
      fica disponível enquanto o OCR roda).
- [ ] [OCR, ADR-0029] Páginas de PDF sem imagem única (escaneadas em
      pedaços ou vetoriais com texto convertido em curvas) não são lidas;
      rasterizar a página exigiria biblioteca nativa. Também: idiomas além
      do português, motor de melhor qualidade como segunda opção
      (AWS Textract, após avaliar a LGPD) e OCR no cadastro com mais de 8
      páginas.
- [ ] [Integrações] Sistemas externos consumindo a API (a identificar; o
      esforço depende de quais forem).
- [ ] [Assinatura] **Atualização automática das assinaturas:** em Configurações → Prazos, campo com a frequência (ex.: a cada 1, 4 ou 24 horas) e o horário permitido para o sistema consultar sozinho a situação dos envios pendentes (o mesmo que o botão "Atualizar situação"), por tarefa em segundo plano (ADR-0015); para de consultar quando o envio termina ou expira.
- [ ] [Templates] Versão de material "em preparação" só em Word, se pedirem (hoje o material gerado de template grava o PDF; "Converter em PDF" continua valendo para qualquer Word).
- [ ] [Ofertas] "Editar no navegador" direto no aviso de documento gerado a partir da oferta (hoje: baixar; a edição fica no data room).
- [ ] [Documentos] Documentos padrão das etapas: cópia para cada negócio (editável por deal), obrigatório/opcional e pendência na etapa, API/MCP e escolha de campos livres ao gerar da etapa (hoje usa o exemplo do modelo).

### Esforço G

- [ ] [Busca, ADR-0031] Perguntas sobre os documentos com IA externa
      (etapa 2) continuam dependendo de decisão; a base (trechos e vetores)
      já existe.

## 3. Versão futura

- [ ] [Funcionalidades simuladas] Tornar reais as três que ainda aparecem
      como "Simulada (demonstração)" em Sobre → Funcionalidades (itens da
      V1 cuja ordem ficou para depois da demonstração, `escopo-v1.md`):
      **diagrama das etapas** (item 10), **limpeza da auditoria com
      exportação** (item 21) e **tarefas automáticas e gatilhos** (itens
      28–29). Registradas em 2026-12-07; mover para a versão cliente as que
      o piloto precisar.
- [ ] [IA] **Chave da IA por escritório:** workspace da Anthropic por
      tenant, com teto de gasto; automatizar a criação e a configuração
      pelo console se a API de administração da Anthropic permitir
      (confirmar). Hoje a chave é uma só no servidor e o consumo é contado
      pelo sistema (decisão menor "Consumo da IA", 2026-12-01).
- [ ] [Negócios] **Exportação completa do negócio em PDF** (item 22 da V1): dados, etapas, documentos, ofertas, tarefas e mensagens com o sigilo de quem exporta; retirada da tela em 2026-11-30 até ser feita por completo (o código das mensagens na exportação já existe).
- [ ] [Acesso] Redefinição de 2FA aprovada pelos administradores dos outros
      tenants que exigem 2FA da pessoa, sem precisar da RGRUBER.
- [ ] [Acesso] Modelos de perfis mantidos pela RGRUBER no console, que os
      tenants existentes podem importar ou atualizar.
- [ ] [White label] Envio de e-mails pelo domínio do próprio cliente (DNS
      do lado dele). Estava na lista de 2026-12-02 e não foi feito (limite
      de uso); retomar quando pedido.
- [ ] [Idiomas] Traduções para inglês e espanhol (base pronta, ADR-0020).
- [ ] [White label] Domínio próprio do cliente (ex.: `mna.cliente.com.br`).
- [ ] [Assinatura] **Assinatura pelo GOV.BR:** acompanhar a abertura da API do assinador do ITI para empresas privadas (anunciada, ainda sem regras publicadas); quando houver, entra como outra plataforma do módulo único (ADR-0024).
- [ ] [Assinatura] Guardar o PDF assinado como nova versão no data room
      (hoje é baixado da plataforma sob pedido).
- [ ] [Ofertas] Importar a carta pela API v1 e pelo MCP (hoje só pela tela); PDF escaneado (sem texto) ainda não passa pelo OCR nesse fluxo (o OCR do ADR-0029 cobre data room e cadastro por documento).
- [ ] [Valuation] Integração direta com sistemas contábeis para importar
      números.
- [ ] [Valuation] Provedor pago de dados de mercado (opção B do WACC, com o
      primeiro cliente pagante; detalhes em "Decisões tomadas").

### Em suspenso (não fazer por ora)

- [ ] [API] Pendências: escrita de cadastros (empresas, pessoas, negócios)
      e envio de arquivos pela API, webhooks, chave somente leitura e
      limite de chamadas por chave.

## Decisões tomadas (a implementar)

* **WACC — dados de mercado** (decisão de 2026-11-29: seguir a
  recomendação):
  * **Feito:** taxa livre de risco buscada na API gratuita do Banco
    Central (SGS).
  * **Feito (2026-11-30):** **tabela de referência** de beta desalavancado
    por setor e prêmios (de mercado, risco país, tamanho/específico) no
    console ("Referências de mercado"), com data e fonte de cada número; o
    WACC por componentes sugere os valores (com fonte e data) e quem monta
    pode mudar. Os valores iniciais são **exemplos** (fonte "a preencher
    pela RGRUBER"): **a RGRUBER precisa trocá-los pelos reais** no console.
  * **Quando houver o primeiro cliente pagante — opção B, provedor pago de
    dados de mercado:** contratar um provedor com API de dados brasileiros
    (curva de juros e NTN-B, betas setoriais de empresas listadas na B3,
    prêmio de risco Brasil e múltiplos de transações comparáveis). O que
    avaliar na escolha: cobertura do setor dos clientes, frequência de
    atualização, licença para exibir os números dentro do sistema e no PDF
    do valuation (redistribuição), custo por usuário ou por consulta, SLA e
    contrato (LGPD: só dados de mercado, nenhum dado de cliente sai). Como
    entra: um módulo único de "dados de mercado" com dois fornecedores
    possíveis (tabela da RGRUBER ou provedor pago), escolhido por
    configuração, sem mudar as telas; cache diário no servidor; cada
    número mostra a fonte e a data. Exige ADR na hora da contratação.

## Dúvidas pendentes

* **Camada extra de acesso antes da produção** (pergunta de 2026-12-07):
  VPN, acesso por identidade (zero trust), lista de IPs por escritório ou
  2FA com passkey obrigatório para todos. Alternativas com prós e contras
  apresentadas em 2026-12-07; caminho anotado na versão cliente (passkey ou
  autenticador para todos + IPs opcionais por escritório). Confirmar a
  escolha e registrar o ADR antes de implementar.
* **IA externa, etapa 2 (IA completa)** e **busca por assunto com IA**:
  exigem novo ADR, contrato com retenção zero e revisão jurídica (a etapa 1
  foi decidida no ADR-0023; a etapa 1,5, só o texto do e-book teaser com
  apelidos para o OnePager, no adendo de 2026-12-01).

## Concluído depois da V1 (até 2026-12-07)

**[Ajustes de 2026-12-07]** Janela de geração de template avisa quando o
documento cita clientes de uma anonimização (antes mostrava "Baixar" e dava
"Documento não encontrado"); OCR lê imagens coladas em Word e PowerPoint;
ajuda da análise de templates corrigida, com teste que valida todas as
mensagens; bandeirinhas sem itens já feitos; auditoria com o nome do
escritório e detalhes legíveis; "Detalhar" do consumo de IA por pessoa;
console com menu lateral e "Por escritório" da IA em janela; lista de
seções do teaser mais larga.

**[Busca, ADR-0031]** Busca por assunto com embeddings calculados no
servidor (pgvector, modelo multilíngue local): "Por palavra", "Por assunto"
ou os dois, na tela, na API (`modo`) e no MCP; só versões visíveis.

**[IA, ADR-0030 e decisão menor de 2026-12-03]** Leitura por IA no cadastro
por documento, com CPF, RG e outros identificadores tapados antes do envio,
ligada em duas chaves (contrato marcado no console e liga do administrador
do escritório), com ajuda na tela. Console → Inteligência artificial:
modelo e limite diário padrão, exceção por escritório e consumo (usos,
tokens e custo por escritório, hoje e no mês), com links para o painel do
provedor.

**[Segurança]** Skill `simular-ataque` (Strix) funcionando contra o
ambiente local, com a sessão pronta do usuário fictício (resultado em
"Versão cliente", Esforço P).

Esqueci minha senha; tela "Sobre"; foto no topo; título da aba com o nome
do tenant; "Concluir" no Próximo passo; bordas dos campos 3:1 no escuro;
antivírus na foto e nas logos; entrada com rosto, digital ou PIN
(passkey); máscara de valor; lançador de módulos; pedidos antes da
Diligência e sem NDA (categoria "Pode ir sem NDA" + Coordenador); grade de
8; kanban de tarefas gerais; guia e referência da API (`/api/referencia`,
com exemplos); anonimização real (CSV, DOCX, XLSX, PPTX e PDF; importação
só de planilhas, com escolha da aba, prévia e tabela ordenável); valuations
reais (WACC por componentes, ponte EV → equity, visão do comprador, ofertas
em valor presente, versões, quem vê, PDF e Excel), com taxa livre de risco
do Banco Central e planilha-modelo para baixar e importar; e-book e
OnePager montados no sistema, também em PPTX e em página web com link
privado; notas internas do negócio (áreas restritas); busca no texto das
mensagens; login com Google e Microsoft (item 3); servidor MCP só de leitura, com OAuth para claude.ai, ChatGPT
e modo de voz do Claude (ADR-0028); Ctrl K em negócios, empresas e
pessoas, com "Perguntar ao sistema"; IA externa no "Pergunte ao sistema",
etapa 1 (ADR-0023); aba "APIs e IA" (APIs; IA e MCP); assinatura
eletrônica pela ZapSign (ADR-0024); editor completo de tema (ADR-0025);
edição de DOCX no navegador com OnlyOffice (ADR-0026); filtro por grupo
econômico e CNPJ na anonimização; templates de documentos com tags
(ADR-0027): análise por contexto, campos livres, tipos por tela (negócio,
oferta, contrato e os quatro materiais), "Gravar também como template",
gerar em PDF ou em Word e "Converter em PDF" para qualquer Word do data
room; termos da carta na oferta, importar oferta da carta e gerar
documento da oferta; gaveta de materiais nova (abas, tabela, editar a
versão em revisão); "Ver no navegador" a versão que espera a revisão da
anonimização; arquivos do contrato no editor do navegador; escolha de
signatários entre as pessoas do negócio; item "Documentos" e prazo de
exclusão de versão configurável nas Configurações; logomarca no PDF e no
PPTX dos materiais; tela "Sobre" com termos de uso e política de
privacidade (rascunho para o jurídico) e componentes de código aberto
(lista gerada no build), também no console; mensagens na exportação do
negócio (mesmo sigilo da aba Mensagens); logo em SVG higienizado, com PNG
para os e-mails; pesos padrão do valuation (40/30/30, patrimonial e regra
de bolso zerados e fora do comparativo), edição em abas por método e tabela
de referência de beta e prêmios no console; aceitar o convite entrando com
Google ou Microsoft (só com o mesmo e-mail do convite; ver
`autenticacao-e-sessao.md`); "Gerar com IA" no OnePager teaser a partir do
e-book teaser (etapa 1,5, adendo de 2026-12-01 ao ADR-0023: nomes trocados
por apelidos, confirmação de quem gera, proposta local se a IA falhar) e
consumo da IA (tokens e custo estimado por escritório, ícone de consumo nas
telas com IA); cadastro por documento também lê DOCX (adendo de 2026-12-02
ao ADR-0021); confirmar operações sensíveis com rosto, digital ou PIN
(passkey), código do autenticador ou senha (ver `autenticacao-e-sessao.md`);
auditoria com campos legíveis (negócio, empresa, pessoa,
documento, versão, oferta, contrato, valuation, perfil etc. aparecem pelo
nome atual, ou "registro excluído" / "registro sem acesso", resolvidos em
lote na hora de exibir; o identificador fica no evento e no tooltip); selo
"Gerado do template X" nas versões do data room e nos arquivos do contrato
gerados de template (origem guardada na versão, com o nome da hora de gerar);
lançamento das apurações mensais dos honorários variáveis no contrato (aba
"Apurações": horas ou base do mês, limite mensal, aviso ao financeiro); anonimização a pedido do titular, LGPD (decisão de 2026-12-02, alternativa A, anonimizar no lugar: registro do pedido com prazo de 15 dias e alerta, atendimento irreversível com confirmação do nome, exceções por obrigação legal; em Pessoas e em Configurações; ver `dados-pessoais.md`); CPF nos modelos de contrato (adendo de 2026-12-02 ao
ADR-0007: tag de CPF só em template de contrato, preenchida só para quem vê
dado sensível, auditada e com o documento gerado de acesso restrito a quem
gerou); envio para fora do sistema por link com prazo (documentos do data
room, e-book e OnePager a quem não usa o sistema: aprovação de um coordenador
do vendedor, página pública com código de 6 dígitos por e-mail, revogação,
downloads registrados e auditados; permissão "Documentos × enviar para fora");
OCR local de imagens e PDFs escaneados em segundo plano (ADR-0029), para a
busca, o cadastro por documento e o aviso da anonimização; templates ligados
aos documentos padrão das etapas ("Gerar" na etapa) e endereço de sócios,
signatários e representantes nas tags; "Pergunte ao sistema" com resposta
local primeiro e "Melhorar resposta com IA" sob demanda.
Detalhes em `dominio.md`. Roteiro de testes manuais em
`testes-manuais-2026-12.md`.
