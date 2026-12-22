# MNA: autenticação e sessão

Políticas do MNA dentro do baseline de segurança (ADR-0006), implementadas
com Better Auth (ADR-0005).

## Convites e entrada

* **Somente administradores** (do tenant ou da RGRUBER) convidam.
* Cadastro **só por convite**, com **confirmação do convidado por e-mail**.
* Convite **expira em 3 dias**.
* Os primeiros administradores de cada tenant são cadastrados pela RGRUBER
  no console.

## Formas de login

Todas as gratuitas, para todos os usuários:

* E-mail e senha
* Link mágico (link de uso único enviado por e-mail)
* Passkey
* Google (construído em 2026-11-30; ver "Login com Google e Microsoft")
* Microsoft (construído em 2026-11-30; ver "Login com Google e Microsoft")

## Login com Google e Microsoft (construído em 2026-11-30)

* **Cadastro continua só por convite:** fora do aceite de um convite, o
  login social só abre sessão para conta que já existe e tem vínculo ativo
  no tenant do endereço. E-mail desconhecido nunca vira conta; e-mail sem
  acesso ao endereço é recusado.
  A mensagem é a mesma nos dois casos ("o acesso é só por convite…"), para
  não revelar se o e-mail tem conta na plataforma (ADR-0019, regra 5).
* **Aceitar o convite com Google ou Microsoft** (construído em 2026-12-01):
  na tela do convite (link do e-mail, só convites de tenant), além de criar
  a senha, há "Aceitar com Google" e "Aceitar com Microsoft".
  * O convite só é aceito se o e-mail **confirmado pelo provedor** for igual
    ao e-mail do convite (comparação sem diferenciar maiúsculas, espaços e
    forma Unicode). E-mail diferente ou não confirmado: a pessoa volta à
    tela do convite com a mensagem "o e-mail confirmado pelo provedor não é
    o e-mail do convite", sem mostrar o e-mail usado no provedor; nenhuma
    conta é criada e o convite continua pendente.
  * Ao aceitar: cria a conta sem senha (ou usa a que já existe com o mesmo
    e-mail), liga a conta do provedor, ativa o vínculo com os perfis e a
    marcação de 2FA do convite e marca o convite como usado (uso único; a
    validade de 3 dias continua). Convite expirado ou usado é recusado no
    início e de novo na volta do provedor.
  * O 2FA segue a política do tenant, como no aceite com senha: se exigido,
    a pessoa cadastra o fator no primeiro acesso.
  * Auditoria: "convite.aceito" com o método (google ou microsoft) e
    "convite.aceite_recusado" com o método e o motivo (sem e-mail).
  * Como funciona por dentro: o início confere o convite e guarda só o id
    dele no estado do provedor, como dado do servidor (o navegador não
    altera); os provedores ficam com `disableImplicitSignUp` (conta nova só
    com pedido de cadastro, e pedido de cadastro sem convite válido é
    recusado); na volta, a criação da conta e a abertura da sessão conferem
    convite e e-mail (`src/server/auth/auth.ts`, `services/convites.ts`).
  * Sem as variáveis do provedor, os botões seguem a regra das
    funcionalidades simuladas (aviso fora da produção; somem em produção).
* **Depois do aceite:** a pessoa entra com Google ou Microsoft usando o
  mesmo e-mail (ou com senha, se criou uma).
* **Ligação da conta:** no primeiro login social, a conta é ligada ao
  provedor pelo e-mail, só se o provedor confirmar o e-mail (padrão do
  Better Auth; a Microsoft só confirma em contas com e-mail verificado).
* **Sessão e 2FA:** valem as regras de área do ADR-0019 (sessão presa ao
  endereço, sessão única por endereço). Quem tem aplicativo autenticador
  digita o código depois do provedor; quem tem 2FA exigido e só passkey
  precisa entrar com a passkey (o login social sozinho não conta como dois
  fatores). Cada entrada vai para a auditoria (método google ou microsoft).
* **Ligado por variável:** cada provedor só existe com as suas variáveis
  (`GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`; `MICROSOFT_CLIENT_ID`/
  `MICROSOFT_CLIENT_SECRET`/`MICROSOFT_TENANT_ID`). Sem elas, o botão fica
  com o aviso de demonstração fora da produção e some em produção
  (funcionalidades simuladas). Os tokens do provedor ficam criptografados.

* **Onde fica a ajuda nas telas:** no tenant, a aba "Login Google e
  Microsoft" de "Usuários e acesso" (só administradores) mostra as regras
  para as pessoas, o que o escritório faz e a situação (configurado ou não).
  A parte técnica (este passo a passo, variáveis, quando fazer cada tarefa e
  os endereços de retorno de todos os tenants ativos) fica só no console,
  na página "Login Google e Microsoft" (equipe da RGRUBER).
* **Ao criar um tenant (2026-12-22):** o console abre a página do tenant com
  o quadro "Próximos passos para este endereço": registro no DNS (sem
  curinga), endereço em `SITE_ENDERECOS` (HTTPS da máquina) e os endereços
  de retorno do Google e da Microsoft, prontos para copiar. As chaves
  (`*_CLIENT_ID`/`*_CLIENT_SECRET`) valem para todos os tenants; só a lista
  de endereços de retorno de cada provedor cresce.
* **Vencimento do segredo da Microsoft (2026-12-22):** o segredo vence (até
  24 meses; o do Google não vence). A data vai em
  `MICROSOFT_CLIENT_SECRET_VENCIMENTO` (AAAA-MM-DD), porque o sistema não
  consulta a Microsoft. A página "Login Google e Microsoft" do console mostra
  a data; a partir de 45 dias antes (ou vencido, ou data inválida) o início
  do console mostra um aviso com o que fazer. Sem a data, a página pede para
  preenchê-la.
* **Diretórios corporativos da Microsoft (2026-12-22):** empresas com
  Microsoft 365 podem bloquear apps não aprovados pelo administrador delas
  (aconteceu com uma conta da Quicksoft no teste). A pessoa vê a tela da
  Microsoft pedindo aprovação; o administrador do diretório do cliente
  precisa consentir o app uma vez. Contas pessoais e diretórios sem essa
  regra entram direto.
* **Microsoft só com e-mail confirmado (decidido em 2026-12-22):** a conta
  só é ligada (e o convite só é aceito) se a Microsoft confirmar o e-mail.
  No Entra, em "Configuração do token › Adicionar declaração opcional ›
  ID", marcar `verified_primary_email` e `verified_secondary_email`
  (aceitar a permissão do Microsoft Graph que o portal oferece). Contas
  Microsoft pessoais não trazem essa confirmação: entram com senha, passkey,
  link ou Google. Em toda recusa da Microsoft a tela de entrada (e a do
  convite) mostra essa dica, exista a conta ou não.
* **Foto do provedor (2026-12-22):** não é usada (Google e Microsoft); a
  foto da conta é só a enviada em "Minha conta", que passa pelo antivírus.

### Passo a passo: criar os aplicativos (gratuito)

O endereço de retorno é sempre
`<protocolo>://<slug>.<domínio>/api/auth/callback/<provedor>`, um por
tenant (os provedores não aceitam curinga). Exemplos:

* Local: `http://exemplo.localhost:3000/api/auth/callback/google` (e
  `.../callback/microsoft`). O Google **recusa** esse endereço (exige
  domínio público, e `http` só vale para `localhost` puro): testar o login
  com Google num ambiente publicado com HTTPS.
* Demonstração: `https://bt.mna.rgruber.com.br/api/auth/callback/google`.

Ao criar um tenant novo, acrescente os endereços dele nos dois provedores.

**Google (Google Cloud Console, console.cloud.google.com):**

1. Crie um projeto (ex.: "Login do sistema") ou use um existente.
2. Em "APIs e serviços › Tela de consentimento OAuth" (ou "Google Auth
   Platform › Branding"): tipo **Externo**; nome do aplicativo (o nome do
   produto), e-mail de suporte, logo opcional, domínio autorizado (o
   domínio da demonstração ou da produção) e e-mail do desenvolvedor.
   Escopos: só os básicos (`openid`, `email`, `profile`), que não
   exigem verificação do Google. Publique o aplicativo ("Em produção"); em
   "Teste", só os e-mails cadastrados como testadores conseguem entrar.
   Para publicar, o Google exige os endereços públicos da **página
   inicial** e da **política de privacidade** (Branding › Domínio do app);
   enquanto o sistema não tiver essas páginas, use o modo "Teste" e
   cadastre em "Público-alvo › Usuários de teste" as contas Google que vão
   testar (até 100).
3. Em "Credenciais › Criar credenciais › ID do cliente OAuth": tipo
   **Aplicativo da Web**. Em "URIs de redirecionamento autorizados",
   acrescente o endereço de retorno de cada tenant (e o local, para
   testes). "Origens JavaScript autorizadas" ficam vazias.
4. Copie o **ID do cliente** e a **chave secreta** para
   `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` (no `.env` local ou nas
   variáveis do ambiente da Vercel) e reinicie a aplicação.

**Microsoft (Microsoft Entra, entra.microsoft.com ou portal.azure.com):**

1. Entre com uma conta Microsoft (uma conta gratuita do Azure serve) e abra
   "Microsoft Entra ID › Registros de aplicativo › Novo registro".
   Conta Microsoft **pessoal** (mesmo com e-mail da empresa) não basta:
   o portal tenta o diretório interno "Microsoft Services" e recusa
   (AADSTS16000), também em `entra.microsoft.com/<id do diretório>`.
   É preciso um diretório próprio: conta gratuita do Azure (pede cartão) ou
   conta corporativa (Microsoft 365). Tentado em 2026-12-11; decidido
   deixar para quando o login social for ligado.
2. Nome (o nome do produto). Em "Tipos de conta com suporte", escolha
   **Contas em qualquer diretório organizacional e contas pessoais da
   Microsoft** (vale para qualquer escritório) ou, para restringir a uma
   empresa, "somente este diretório".
3. Em "URI de Redirecionamento", plataforma **Web**, coloque o endereço de
   retorno de um tenant; depois, em "Autenticação", acrescente os demais.
4. Na página do aplicativo, copie o **ID do aplicativo (cliente)** para
   `MICROSOFT_CLIENT_ID`. Se restringiu a um diretório, copie o **ID do
   diretório (locatário)** para `MICROSOFT_TENANT_ID`; senão, deixe vazio.
5. Em "Certificados e segredos › Novo segredo do cliente", escolha a
   validade (até 24 meses) e copie o **Valor** (aparece uma vez) para
   `MICROSOFT_CLIENT_SECRET`. Anote o vencimento: o segredo precisa ser
   trocado antes dele.
6. Em "Permissões de API", mantenha só `User.Read` (Microsoft Graph,
   delegada), que já vem marcada. Reinicie a aplicação.

## Link mágico (decidido em 2026-11-17)

* **Substitui só a senha:** quem tem segundo fator digita o código (ou usa
  a passkey) depois do link; o link nunca dispensa o 2FA.
* Vale **10 minutos** e **uma vez**; só é enviado se a conta tem acesso ao
  endereço, mas a resposta na tela é sempre a mesma.
* Abrir o link mostra um botão **"Entrar"**; o login não é automático,
  porque antivírus de e-mail abrem links sozinhos e gastariam o link.

## Passkey (decidido em 2026-11-17)

* **Login completo:** passkey sozinha já vale como dois fatores (aparelho +
  digital, rosto ou PIN), sem senha nem código.
* A sessão registra se foi aberta com dois fatores; áreas que exigem 2FA
  (o console sempre) recusam sessão aberta só com senha ou só com link.
* **Reconhecimento facial (2026-11-26):** é feito pela passkey, com o
  Face ID, o Windows Hello ou a biometria do celular. O rosto e a digital
  nunca saem do aparelho; o sistema não recebe nem guarda biometria (sem
  dado pessoal sensível novo). As telas dizem "rosto, digital ou PIN
  (passkey)". Serviço de biometria facial próprio: descartado.
* No desenvolvimento local, cada passkey fica presa ao subdomínio
  (`*.localhost`); na demonstração e na produção, vale em todo o domínio.

## Senha

* Mínimo de **12 caracteres**, máximo de 128, sem regras de composição
  (NIST 800-63B); limite de tentativas próprio (ver abaixo). Mantido em
  2026-12-11, quando se pediu exigir maiúscula, minúscula, número e
  símbolo: o ASVS (V6.2.5, nível 1) proíbe; a explicação fica no cartão
  "Política de senhas" da tela de segurança do console.
* Medidor de força ao criar senha (aceite de convite e "Esqueci minha
  senha"): barrinhas (muito curta, fraca, razoável, boa, forte) e dicas.
  Só orienta, não recusa senha que cumpra a regra
  (`src/config/forca-da-senha.ts`).
* "Esqueci minha senha" recusa a senha nova igual à atual (só a atual; não
  se guarda histórico de senhas).
* Ainda não há conferência com listas de senhas comuns ou vazadas (ASVS
  V6.2.4 e V6.2.12, abertos no checklist).
* Mensagem de erro única no login, sem revelar se o e-mail tem conta.

### Esqueci minha senha (2026-11-26)

* Opção na tela de entrada: a pessoa informa o e-mail e recebe um link
  para criar senha nova, que vale **15 minutos** e **uma vez**.
* Só é enviado se a conta tem acesso ao endereço do pedido, e o link só
  funciona nesse endereço; a resposta na tela é sempre a mesma.
* No máximo um link por minuto para a mesma conta.
* Trocar a senha encerra todas as sessões abertas, envia um aviso por
  e-mail ("sua senha foi alterada") e registra o evento na auditoria. O
  2FA continua exigido no próximo login.

### Limite de tentativas (2026-12-01, revisão de segurança A1)

Feito na camada de serviços (`limite-de-uso.ts`, tabela `limite_de_uso`
no Postgres, válido entre as instâncias da Vercel), com janela deslizante.
As chaves são hashes; nenhum e-mail ou IP em claro.

| Ação | Por IP + conta | Pela conta (em qualquer endereço) | Por IP |
|---|---|---|---|
| Senha (login e aceite de convite com conta existente) | 5 falhas / 15 min (era 10 até 2026-12-07) | 30 falhas / 1 h | 100 falhas / 15 min |
| Pedir link mágico | 3 / 15 min | 6 / 1 h | 30 / 15 min |
| Esqueci minha senha | 3 / 15 min | 6 / 1 h | 30 / 15 min |
| Usar link mágico | — | — | 20 / 15 min |
| Confirmar operação sensível (só falhas) | 5 / 15 min | 10 / 1 h | 50 / 15 min |

* Na senha, a tentativa certa não conta (só as falhas). A contagem é feita
  antes de tentar: pedidos em paralelo não furam o limite.
* Bloqueado: login e convite mostram "Muitas tentativas seguidas. Aguarde
  alguns minutos" (a mesma mensagem exista ou não a conta); link e "esqueci
  a senha" respondem como sempre, sem enviar nada.
* Auditoria `acesso.bloqueado` (uma por janela), só com o motivo e, se a
  conta existe, o id dela.
* **Como libera** (2026-12-07): sozinho, em no máximo cerca de 15 minutos
  (1 hora no limite pela conta), sem administrador. Trocar a senha por
  "Esqueci minha senha" apaga as falhas da conta e do endereço em que a
  troca foi feita: a entrada com a senha nova é liberada na hora (a regra
  só por IP continua). Passkey, Google/Microsoft e o link de acesso por
  e-mail não passam por esse limite. A tela de entrada mostra essas
  informações junto do aviso de bloqueio, com o "?".
* **Bloqueio malicioso:** quem souber o e-mail pode esgotar o limite pela
  conta (30 falhas/h) e impedir a entrada **por senha** por até 1 hora.
  Passkey e Google/Microsoft não passam por esse limite e continuam
  funcionando; por isso o limite pela conta é alto e curto.
* O IP vem de `x-real-ip`/`x-forwarded-for`, definidos pelo proxy da
  Vercel. Fora dela pode ser forjado; por isso sempre existe a regra pela
  conta. Sem IP conhecido, valem só as regras pela conta.
* O código do 2FA tem limite próprio do Better Auth (5 por cookie e
  bloqueio da conta após 10 erros).
* API v1 e MCP: 120 requisições/min por credencial e 600/min por IP
  (429 com `Retry-After`); lote do MCP de no máximo 20 mensagens.

## Segundo fator (2FA)

* **Métodos:** passkey **ou** aplicativo autenticador (ex.: Google ou
  Microsoft Authenticator), à escolha do usuário.
* **Não** usar código por e-mail ou SMS como segundo fator (não aceito pelo
  NIST 800-63B; com link mágico, seria o mesmo canal do login).
* **Console da RGRUBER:** 2FA sempre obrigatório.

### Exigência no tenant (decidido em 2026-11-17)

* **As regras se somam:** o 2FA é exigido de uma pessoa se o tenant exige
  de **todos**, **ou** se o **perfil** dela exige, **ou** se ela foi
  **marcada individualmente**. Desligar uma regra não apaga as outras.
* **Administradores do tenant sempre** precisam de 2FA.
* **Por perfil** (decidido em 2026-11-18): cada perfil do tenant tem a
  opção "exige 2FA"; basta um perfil da pessoa exigir.
* **Seguro por padrão no convite** (decidido em 2026-11-18): o convite vem
  com "Exigir 2FA" **marcado** (marcação individual); o administrador pode
  desmarcar. Desmarcar a individual não libera quem é obrigado por perfil,
  pelo tenant ou por ser administrador: vale sempre a regra mais segura.
* Depois do convite, a marcação individual muda no detalhe do usuário
  (Usuários → pessoa); a de perfil, na tela do perfil; a de todos, em
  Usuários.
* **Bloqueio imediato:** quem passa a ser obrigado e não tem 2FA só vê a
  tela de configuração no próximo acesso. Quem tem 2FA mas entrou só com
  senha ou só com link precisa entrar de novo com dois fatores.
* A exigência é por tenant; os **fatores são da conta** (ADR-0019): a
  passkey ou o autenticador configurados valem em todos os tenants da
  pessoa.

### Recuperação (decidido em 2026-11-17)

* **Pela própria pessoa:** códigos de recuperação (10, uso único) gerados
  ao configurar o aplicativo autenticador; a tela de segurança incentiva
  cadastrar uma segunda passkey.
* **Administrador do tenant pode sempre:** exigir 2FA, revogar o acesso e
  remover um aparelho perdido (uma passkey ou o autenticador) **desde que
  reste outro fator**.
* **Redefinição completa** (a conta fica sem nenhum fator): o administrador
  do tenant faz se **nenhum outro tenant exige 2FA** da pessoa; caso
  contrário, só a RGRUBER, pelo console, com motivo obrigatório e
  confirmação prévia da identidade da pessoa (procedimento, fora do
  sistema).
* Toda redefinição apaga autenticador, códigos e passkeys, encerra todas as
  sessões da pessoa, avisa por e-mail e é auditada.
* Aprovação da redefinição pelos outros tenants (sem a RGRUBER): backlog.

## Entrada de desenvolvimento (decidido em 2026-11-18)

Só para agilizar testes locais: entrar informando apenas o e-mail.

* Ligada por `DEV_ENTRAR_SO_COM_EMAIL=sim` no `.env` (desligada por
  padrão) e aceita **somente** em endereços `*.localhost`, fora de produção.
* A aplicação **recusa iniciar em produção** com a marcação ligada (mesma
  regra das funcionalidades simuladas).
* A tela mostra uma faixa de aviso "modo desenvolvimento"; a sessão conta
  como de dois fatores; cada entrada gera evento de auditoria próprio.
* Valem as demais regras: vínculo ativo, tenant não suspenso, papel do
  console.

## Aceite dos termos de uso (construído em 2026-12-08; desligado na v0)

> **Desligado na v0** (decisão de 2026-12-08): na v0 vale o termo assinado
> entre as empresas. Ligar na versão cliente (`TERMOS_DE_USO=exigir`;
> item no backlog).

* No primeiro acesso a cada tenant, **depois de entrar e do 2FA em dia**,
  a pessoa vê os termos de uso inteiros, marca "Li e aceito" e clica em
  "Aceitar e continuar"; até aceitar, nenhuma tela, ação, API por sessão ou
  token do MCP do tenant funciona (só Sair). Chaves de API de usuários de
  serviço não pedem aceite (quem cria a chave é o administrador, que aceitou).
* Texto em `src/i18n/mensagens/pt-BR/termos.json`; versão em
  `src/config/termos.ts`. Mudou o texto: subir a versão, e todos aceitam de
  novo no próximo acesso.
* Ligado por ambiente: só com `TERMOS_DE_USO=exigir`; sem a variável,
  desligado (a coluna e a consulta mostram "Não exigido").
* Prova: tabela `aceite_de_termos` (imutável) com tenant, pessoa, nome e
  e-mail do momento, data e hora, IP, navegador, idioma, endereço, sessão,
  versão e hash SHA-256 do texto exibido; evento de auditoria
  "termos.aceitos" com versão e hash (sem IP). Visível na lista de usuários
  do tenant (coluna Termos; IP e navegador ao passar o mouse) e no console
  (tenant → "Usuários e aceite dos termos", consulta auditada).
* O termo assinado entre as empresas (minuta em
  `docs/projeto/juridico/termo-versao-restrita-v0.md`) é separado deste
  aceite individual.

## Sessão

* **Duração máxima:** 8 horas; depois, novo login.
* **Inatividade:** saída automática após 1 hora sem uso.
* **Uma sessão por usuário por endereço:** um novo login num endereço
  encerra a sessão anterior naquele endereço (em outro dispositivo);
  sessões em outros tenants e no console continuam (ADR-0019).
* Sessão válida só no endereço onde foi criada (tenant ou console;
  ADR-0011).

## Confirmar que é você (operações sensíveis; construído em 2026-12-02)

Antes de certas operações, mesmo com a sessão aberta, o sistema pede para a
pessoa provar quem é de novo ("confirmação recente"). Quem exige é a camada
de serviços (`services/confirmacao-recente.ts`), então vale para todas as
telas; o diálogo "Confirme que é você" só pergunta e repete a ação.

* **Operações:** excluir negócio, versão de documento, valuation, empresa,
  pessoa, contrato ou versão de arquivo do contrato; baixar em lote (ZIP do data room e exportação do
  negócio; o download de um documento só **não** pede); revelar dados
  sensíveis (CPF, RG, cônjuge, salário e conta bancária), inclusive gerar
  documento de template que preencha algum CPF (sem CPF preenchido, não pede;
  desde 2026-12-12); trocar permissões
  (matriz do perfil e individual, modo de permissões, "exige 2FA" do perfil),
  perfil e administrador de um usuário; excluir perfil; atender pedido de
  titular (LGPD). A conferência de permissão vem antes: quem não pode nunca
  vê o pedido de confirmação.
* **Janela:** 5 minutos por padrão, por sessão; o administrador do tenant
  escolhe de 1 a 15 minutos em Configurações → Prazos (decisão de
  2026-12-07; mudança auditada). A confirmação fica gravada na sessão
  (coluna `confirmado_em`), nunca no navegador; sessão nova (novo login)
  começa sem confirmação. Passada a janela, volta a pedir.
* **Como confirmar (um só método, o mais forte que a pessoa tem):** passkey
  (rosto, digital ou PIN; desafio de uso único guardado na sessão, resposta
  conferida contra as chaves da própria pessoa); sem passkey, o código do
  aplicativo autenticador (TOTP); sem nenhum dos dois, a senha. Quem só entra
  por Google ou Microsoft e não tem senha nem fator não consegue confirmar:
  precisa cadastrar uma passkey ou o autenticador em Segurança. A
  confirmação não troca nem renova a sessão.
* **Tentativas:** falhas contam no limite de tentativas (motivo
  "confirmacao" em `limite-de-uso.ts`: 5 falhas por IP + conta em 15 min, 10
  pela conta em 1 h, 50 por IP em 15 min); a certa não conta. Bloqueado, vale
  até para o código certo, com a mesma mensagem de "muitas tentativas".
* **Auditoria:** "confirmacao.confirmada" e "confirmacao.recusada", só com o
  método (ou o motivo "limite"); nenhum código, senha ou dado pessoal.
* **API com chave e MCP:** não pedem confirmação interativa, porque não há
  pessoa para perguntar. A chave de API só existe por decisão de um
  administrador e segue as permissões do perfil; o MCP é só leitura e mostra
  dados sensíveis mascarados. Para o serviço, essas credenciais não têm
  sessão de navegador (`sessaoId` sem formato de sessão) e passam direto; o
  editor de documentos também.
* **Na tela:** o serviço devolve o erro `confirmacao.erros.necessaria`; a
  ação o traduz com uma marca invisível no início do texto, que
  `useAcaoComAtualizacao` e `comConfirmacao` (`components/acesso/confirmacao-recente.tsx`)
  reconhecem para abrir o diálogo e repetir a ação uma vez. O ZIP do data
  room (rota da API) devolve o mesmo código e a tela repete o pedido.
* **Testes:** `confirmacao-recente.test.ts` liga a exigência (nos demais
  testes ela é desligada pelo ambiente de testes, só com `NODE_ENV=test`).

## Conta e vínculo (ADR-0019)

* Cada pessoa tem **uma conta** na plataforma (uma senha, um 2FA) e um
  **vínculo** por tenant; revogar o vínculo na BT não afeta outros tenants.
* Nenhuma tela de um tenant revela se um e-mail já tem conta na plataforma.

## Desligamento

* Administradores revogam o acesso de forma **imediata**: a revogação
  encerra as sessões ativas e invalida chaves de API do usuário.
* Acessos **não expiram** automaticamente ao encerrar o deal: deals
  encerrados seguem disponíveis para consulta.

## Chaves de API

* Geradas **somente por administradores**.
* Cada chave pertence a um tenant e respeita as mesmas permissões das
  telas.
* **Construído em 2026-11-22 (itens 25 e 26):** tela Administração › Chaves
  de API. Cada chave é um **usuário de serviço** com o **perfil do tenant**
  escolhido (e uma pessoa "Chave de API: nome", para ser incluída como
  participante dos negócios que deve ver). Validade opcional.
* O segredo (`chv_…`) aparece **uma única vez**; guarda-se só o hash. Uso:
  cabeçalho `Authorization: Bearer <segredo>`, só no endereço do tenant da
  chave (outro endereço recusa).
* **Revogar** corta na hora (e encerra o vínculo do usuário de serviço);
  último uso registrado. Criação e revogação auditadas.
* Usuários de serviço não aparecem na lista de Usuários e nunca recebem
  e-mail.
* Rotas da v1 (documentação em `/api/docs`): negócios, documentos (lista,
  link de download auditado, busca), tarefas (lista e criação), mensagens
  (conversas, leitura e envio) e cadastros (empresas e pessoas, dados
  sensíveis mascarados).

## OAuth do MCP (ADR-0028; construído em 2026-11-30)

Para o claude.ai, o ChatGPT e o modo de voz do app do Claude, que conectam
servidores MCP pelo login da própria pessoa.

* **Servidor OAuth do Better Auth** (`@better-auth/oauth-provider`), em cada
  endereço de tenant: registro dinâmico de clientes (aberto, como o MCP
  pede), código de autorização com PKCE (S256) e tokens opacos guardados só
  como hash. Metadados em `/.well-known/oauth-protected-resource/api/mcp`
  (recurso) e `/.well-known/oauth-authorization-server/api/auth`
  (servidor). Das rotas do Better Auth, só as do OAuth respondem por HTTP.
* **Token preso ao tenant:** vale só no endereço em que foi autorizado e só
  para o MCP desse endereço; em outro tenant, 401. Escopo único
  `mcp:leitura` (mais `offline_access`, para renovar sem novo login).
* **Antes de autorizar:** login no tenant, vínculo ativo e, quando exigido,
  sessão com dois fatores (ou configurar o 2FA). Sem login, a pessoa vai à
  tela de entrada e, depois de entrar, volta ao pedido.
* **Tela "Autorizar conexão":** nome do aplicativo (informado por ele),
  endereço de retorno, em nome de quem, escritório, só leitura. Autorizar
  ou recusar ficam na auditoria.
* **O token age como a pessoa:** mesmas permissões e sigilo; vínculo
  revogado ou 2FA passado a obrigatório sem fator cadastrado cortam o
  acesso na hora. Validade: 1 hora (acesso) e 30 dias (renovação). A
  conexão não depende da sessão das telas (sair não desconecta o
  assistente).
* **Revogação:** a pessoa vê e revoga as conexões em Minha conta; o
  administrador vê e revoga as do tenant em Configurações › APIs e IA ›
  IA e MCP. Revogar apaga o consentimento e invalida os tokens na hora
  (auditado).
* A chave de API continua valendo para integrações, Claude Code e Claude
  Desktop.
