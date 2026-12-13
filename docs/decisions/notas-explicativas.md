# Notas explicativas

Explicações dos conceitos e ferramentas adotados nas decisões de arquitetura.
Material de leitura para pessoas; não é carregado automaticamente pelo
Claude Code. Decisões em vigor: [README](README.md).

## O que são WSL e Docker (ambiente local do ADR-0003)

* **WSL 2 (Windows Subsystem for Linux):** recurso do Windows que roda um
  Linux de verdade, leve, dentro do próprio Windows, sem máquina virtual
  pesada nem dual boot. Muitas ferramentas de servidor (inclusive o
  PostgreSQL usado na nuvem) nascem para Linux; o WSL permite rodá-las
  localmente como rodam em produção.
* **Docker:** ferramenta que empacota um programa com tudo de que ele precisa
  (sistema base, bibliotecas, configuração) numa **imagem**. Uma imagem em
  execução é um **contêiner**: um processo isolado do resto da máquina. Em
  vez de instalar o PostgreSQL no Windows, baixa-se a imagem oficial
  `postgres:17` e roda-se um contêiner a partir dela.
* **Docker Desktop:** o aplicativo que instala e administra o Docker no
  Windows. Ele usa o WSL 2 como "motor" Linux por baixo.
* **`docker-compose.yml`:** arquivo no repositório que descreve os
  contêineres do projeto (imagem, versão, porta, senha local, pasta de
  dados). `docker compose up -d` sobe tudo; `docker compose down` para.
  Como o arquivo está no git, qualquer máquina (ou projeto criado pelo
  template) obtém o mesmo banco com um comando.
* **Dados persistem** num "volume" do Docker: parar ou reiniciar o contêiner
  não apaga o banco; apagar o volume, sim.
* **Licença:** Docker Desktop é gratuito para uso pessoal e empresas com
  menos de 250 funcionários e menos de US$ 10 milhões de faturamento anual.

## Características do Neon (produção do ADR-0003)

* **Postgres puro e serverless:** só banco de dados, sem autenticação ou API
  embutidas. Toda regra passa pela camada de serviços da aplicação.
* **Integração com a Vercel:** criado pelo Marketplace da Vercel, sem conta
  separada; cobrança, se houver, na fatura da Vercel; a variável
  `DATABASE_URL` é injetada automaticamente no projeto.
* **Sucessor do Vercel Postgres:** o antigo banco nativo da Vercel foi
  migrado para o Neon.
* **Branch por preview:** cada deploy de preview na Vercel pode ganhar uma
  cópia isolada do banco, criada automaticamente.
* **Adormece quando ocioso (plano gratuito):** economiza recursos e acorda
  sozinho; a primeira consulta após o repouso tem latência extra.
* **Driver para serverless:** conexão por HTTP/WebSocket, adequada às funções
  da Vercel.
* **Portável:** por ser Postgres padrão, migra para qualquer outro provedor
  com `pg_dump`/`pg_restore`.
* **Não inclui:** autenticação e armazenamento de arquivos (decisões
  próprias).

## O que são Hono e Zod (ADR-0004)

* **Hono:** framework para construir a API, a parte da aplicação que atende
  outros sistemas com dados, não pessoas com telas. Define as rotas (ex.:
  `GET /api/contatos/42` devolve o contato 42 em JSON; `POST /api/contatos`
  cria um contato) e o que cada uma faz. É leve, roda dentro do Next.js na Vercel ou
  sozinho em qualquer servidor, e o complemento `@hono/zod-openapi` gera a
  documentação Swagger automaticamente. Analogia: o Next.js é a recepção que
  atende pessoas; o Hono é o balcão de protocolo que atende sistemas.
* **Zod:** biblioteca para descrever o formato dos dados e verificá-los.
  Escreve-se uma vez como um dado deve ser, por exemplo:

  ```ts
  const NovoContato = z.object({
    nome: z.string().min(3),
    email: z.string().email(),
    tipo: z.enum(["cliente", "fornecedor", "parceiro"]),
  })
  ```

  Essa única definição serve a quatro usos: (1) **validação**: a API recusa
  dados inválidos com mensagem clara; (2) **Swagger**: a documentação mostra
  campos e valores permitidos; (3) **MCP**: um agente de IA sabe que dados
  fornecer; (4) **telas**: o TypeScript aponta, já no editor, o uso de campos
  inexistentes. Documentação e comportamento nunca divergem.
* **Swagger / OpenAPI:** OpenAPI é o padrão de descrição de APIs; Swagger é
  a página interativa que lê essa descrição e permite consultar e testar
  cada rota pelo navegador.

## O que é Better Auth (ADR-0005)

* **Biblioteca de autenticação** open source em TypeScript que roda dentro da
  própria aplicação (não é um serviço externo). Usuários, sessões e chaves
  ficam em tabelas no nosso PostgreSQL.
* **Funciona por plugins**, ativados conforme a necessidade: e-mail e senha,
  link mágico (login por link enviado ao e-mail), login com Google/Microsoft,
  2FA, passkeys, organizações e convites, papéis, chaves de API para
  integrações e servidor OAuth para clientes MCP.
* **Responde "quem é você?"** (autenticação). "O que você pode fazer?"
  (autorização, como acesso restrito a determinados registros) é regra
  nossa, na camada de serviços.
* **Custo zero por usuário:** importante quando há muitos usuários externos
  (clientes, parceiros, convidados).
* **Responsabilidade nossa:** manter a biblioteca atualizada, configurar
  limite de tentativas e cookies seguros, e construir as telas de login,
  convite e 2FA.
* **Contexto:** a equipe do Auth.js (NextAuth), biblioteca mais antiga do
  ecossistema, juntou-se ao Better Auth em 2025; o Auth.js ficou em
  manutenção.

## Padrões de segurança: ASVS, NIST e LGPD (ADR-0006)

* **OWASP:** fundação sem fins lucrativos que publica padrões abertos e
  gratuitos de segurança de aplicações. O **OWASP Top 10** é a lista das
  falhas mais comuns (conscientização); o **ASVS** é o checklist verificável.
* **ASVS 5.0 (Application Security Verification Standard):** centenas de
  requisitos organizados por tema (autenticação, sessão, autorização,
  validação, criptografia, logs, API, configuração) e em três níveis:
  * **Nível 1:** básico, para qualquer aplicação.
  * **Nível 2:** para aplicações com dados sensíveis ou confidenciais. É o
    adotado.
  * **Nível 3:** para sistemas críticos (bancos, saúde, infraestrutura).
* **Exemplos de requisitos do ASVS:** sessão expira e pode ser revogada;
  cookies com atributos de segurança; limite de tentativas de login;
  mensagens que não revelam se um e-mail está cadastrado; troca de senha
  exige a senha atual; autorização verificada no servidor em todo pedido.
* **NIST SP 800-63B:** diretriz do instituto de padrões dos EUA sobre
  identidade digital, referência mundial. Pontos principais:
  * Senha **longa** em vez de "complexa"; sem obrigar símbolos e números.
  * **Sem troca periódica forçada**; troca apenas se houver suspeita de
    vazamento.
  * Bloquear senhas conhecidas em vazamentos e senhas óbvias.
  * 2FA por **aplicativo autenticador ou passkey**; SMS desaconselhado
    (sujeito a clonagem de chip).
* **Passkey:** login sem senha usando a biometria ou o PIN do dispositivo
  (celular, computador), resistente a phishing.
* **LGPD (Lei nº 13.709/2018):** lei brasileira de proteção de dados
  pessoais. Exige finalidade e base legal para cada dado coletado, coletar
  só o necessário, atender aos direitos do titular (acesso, correção,
  exclusão, portabilidade), proteger os dados e comunicar incidentes
  relevantes à ANPD e aos titulares.
* **OWASP Cheat Sheets:** guias práticos e curtos por tema (ex.: "esqueci a
  senha", MFA, gestão de sessão), usados durante a implementação.
* **Padrão × política:** os padrões dizem *como* fazer com segurança; quem
  pode convidar, quais perfis exigem 2FA ou por quanto tempo guardar a
  auditoria são decisões de negócio de cada projeto.

## Proteção de dados pessoais (ADR-0007)

* **O que a stack já faz sozinha:** senhas com hash (o Better Auth grava só
  uma "impressão digital" irreversível), disco criptografado no Neon
  (protege contra roubo físico, não contra quem acessa o banco) e tráfego
  criptografado (TLS). Os demais dados pessoais ficam legíveis no banco.
* **Pseudonimização:** troca o dado por um código; a ligação com a pessoa
  fica guardada à parte. Para a LGPD continua sendo dado pessoal, mas o
  risco diminui.
* **Anonimização:** remove a ligação de forma irreversível. Deixa de ser
  dado pessoal, mas o dado não serve mais para operar o sistema.
* **Criptografia por campo:** a aplicação embaralha o campo antes de gravar
  e desembaralha ao ler, com uma chave guardada fora do banco. Quem acessa
  só o banco (ou um backup vazado) vê texto ilegível.
* **Índice cego:** um hash do valor, gravado ao lado do campo criptografado,
  que permite buscar por igualdade (ex.: "existe alguém com este CPF?") sem
  revelar o valor.
* **Por que não criptografar tudo:** campos como nome e e-mail de login
  precisam ser pesquisados, ordenados e usados para enviar mensagens. A LGPD
  exige medidas adequadas ao risco, não criptografia de todos os campos.
* **Classificação adotada:** *público* (exibível), *pessoal* (legível, com
  acesso controlado) e *sensível* (criptografado por campo).
* **Logs:** principal fonte de vazamento em sistemas reais. Registra-se o ID
  do usuário, nunca e-mail, CPF ou tokens; o indispensável é mascarado
  (ex.: `r***@dominio.com`).
* **Ambientes de teste:** o branch de preview do Neon é uma cópia do banco de
  produção; por isso previews e banco local usam dados fictícios ou
  anonimizados.
* **Inventário de dados:** lista dos campos pessoais com finalidade, base
  legal, classificação e prazo de retenção. Atende ao registro das operações
  de tratamento exigido pela LGPD (art. 37).
* **Chave de criptografia:** perder a chave significa perder os dados
  criptografados; por isso guarda, backup e rotação da chave são tratados
  como decisão própria.

## Como o Claude Code carrega instruções (ADR-0008)

| Mecanismo | Quando entra no contexto | Economiza contexto? |
|---|---|---|
| Texto no `CLAUDE.md` | Sempre, em toda sessão | Não |
| Arquivo importado com `@caminho` | Sempre: é "colado" junto com o CLAUDE.md | Não, só organiza |
| Rule em `.claude/rules/` com `paths:` | Só ao trabalhar em arquivos daqueles caminhos | Sim |
| Link simples (sem `@`) para documento | Só quando o Claude decide abrir | Sim |
| Skill | Só quando a tarefa corresponde à skill | Sim |

* **Por que limitar o CLAUDE.md:** tudo o que é carregado sempre disputa
  atenção com a tarefa do momento; regras demais carregadas sempre tendem a
  ser menos seguidas.
* **`~/.claude/CLAUDE.md`:** arquivo pessoal, na pasta do usuário, carregado
  em todos os projetos (ex.: idioma, forma de trabalhar).
* **Rule com `paths:`:** arquivo Markdown em `.claude/rules/` com um
  cabeçalho que diz a quais pastas ou arquivos ele se aplica, por exemplo:

  ```markdown
  ---
  paths:
    - "src/server/auth/**"
  ---
  Sempre exigir 2FA para perfis X e Y. Detalhes: docs/projeto/autenticacao-e-sessao.md
  ```

* **Skill:** pacote de instruções para uma tarefa recorrente (ex.: "criar
  rota protegida"), acionado quando a tarefa aparece ou pelo comando
  `/nome-da-skill`.
* **Hook:** comando executado automaticamente pelo Claude Code em momentos
  definidos (ex.: rodar lint após editar um arquivo, avisar se o CLAUDE.md
  passar de 80 linhas). Não depende da memória do Claude.

## Multi-tenant e RLS (ADR-0009)

* **Tenant:** cada empresa cliente que contrata a aplicação, com seus
  próprios usuários, dados e identidade visual. "Multi-tenant" é uma única
  instalação da aplicação atendendo vários clientes, com os dados de cada
  um isolados.
* **Modelos de isolamento:** banco único com coluna `tenant_id` (adotado),
  um schema por tenant, ou um banco por tenant. Quanto mais isolado, mais
  caro de operar.
* **RLS (Row-Level Security, segurança por linha):** recurso do PostgreSQL
  que filtra quais linhas cada conexão pode ver ou alterar. A regra fica no
  banco e vale para qualquer consulta, mesmo que o código esqueça o filtro.
* **Analogia:** a camada de serviços é a recepção do prédio, que confere
  para qual andar a pessoa pode ir; o RLS é a fechadura de cada sala. Se a
  recepção se distrair, a sala de outra empresa continua trancada.
* **Exemplo:**

  ```sql
  -- "Só mostre linhas do tenant da transação atual"
  CREATE POLICY isolamento_tenant ON deals
    USING (tenant_id = current_setting('app.tenant_id')::uuid);
  ```

  A cada requisição, a aplicação informa o tenant ao banco
  (`SET LOCAL app.tenant_id = ...`); a partir daí, `SELECT * FROM deals`
  devolve apenas as linhas daquele tenant, mesmo sem `WHERE`.
* **Por que importa:** o erro mais comum em SaaS é esquecer um filtro de
  tenant numa consulta e mostrar dados de um cliente a outro. Com RLS, esse
  esquecimento não vaza dados.
* **O que o RLS não faz aqui:** regras finas dentro do tenant (ex.: um
  usuário só vê os registros em que foi incluído) continuam na camada de
  serviços.
* **Usuário global:** a pessoa tem um único login e uma participação em cada
  tenant que atende, com papel próprio em cada um.

## White label e tokens de design (ADR-0010)

* **White label:** o cliente usa o sistema com a própria marca (logo, nome,
  cores), como se fosse dele. Aqui, com um discreto "Desenvolvido por
  RGRUBER Consultoria" no rodapé.
* **Variável CSS:** um "apelido" para um valor de estilo, definido num lugar
  só e usado em toda a interface. Trocar o valor do apelido muda todas as
  telas de uma vez, sem novo deploy.
* **Token de design semântico:** variável com nome que diz *para que serve*,
  não *qual cor é*. Ex.: `primary` (cor principal de ação), `text-muted`
  (texto secundário), `border`. Os componentes usam sempre os tokens; o
  tenant muda o valor deles.
* **Por que proibir cor fixa no código:** se um botão usa `#123E7A`
  diretamente, ele ignora a marca do tenant. Com o token `primary`, ele
  acompanha qualquer marca e permite ampliar a personalização no futuro sem
  mexer nos componentes.
* **Tons derivados:** a partir da cor primária escolhida, o sistema calcula
  automaticamente as variações (mais clara para fundos, mais escura para
  hover, a cor de texto legível sobre ela).
* **WCAG AA:** padrão internacional de acessibilidade; exige contraste
  mínimo de 4,5:1 entre texto normal e fundo (3:1 para texto grande). Abaixo
  disso, pessoas com baixa visão ou em telas ruins não conseguem ler.
* **SVG higienizado:** SVG é texto e pode conter código executável; um logo
  SVG enviado por usuário precisa ter scripts e links externos removidos
  antes de ser exibido, ou o upload aceita só PNG/WebP.

## Subdomínios e console (ADR-0011)

* **Subdomínio:** a parte antes do domínio principal. Em `bt.mna.com.br`,
  `bt` é o subdomínio do tenant BT; em `admin.mna.com.br`, `admin` é o
  console da RGRUBER.
* **Subdomínio coringa (`*.mna.com.br`):** configuração de DNS que faz
  qualquer subdomínio apontar para a aplicação; assim, um tenant novo
  funciona sem mexer no DNS.
* **Uma aplicação, duas "portas":** console e tenants rodam no mesmo
  código; a aplicação olha o endereço digitado e decide qual área mostrar.
  Para o usuário, parecem sistemas separados.
* **"O endereço identifica, a sessão autoriza":** digitar `bt.mna.com.br`
  não dá acesso a nada; o sistema confere se a pessoa logada participa do
  tenant BT.
* **Cookie restrito ao host:** o "crachá" de login emitido em
  `bt.mna.com.br` não vale em `xyz.mna.com.br` nem em `admin.mna.com.br`.
* **Slug:** o nome curto do tenant usado no endereço (`bt`, `xyz`).

## Armazenamento de arquivos (ADR-0012)

* **Armazenamento de objetos:** serviço feito para guardar arquivos
  ("objetos") de qualquer tamanho, barato e durável. O banco guarda só as
  informações sobre o arquivo (nome, versão, quem enviou); o arquivo fica
  no armazenamento.
* **Protocolo S3:** a "língua" criada pela Amazon para conversar com
  armazenamento de objetos, hoje padrão de mercado. AWS S3, Cloudflare R2 e
  MinIO falam a mesma língua; por isso dá para trocar de um para outro só
  mudando a configuração.
* **AWS S3:** o serviço original da Amazon; tem região em São Paulo.
* **Cloudflare R2:** alternativa compatível com S3, com franquia gratuita e
  download sem custo de tráfego; sem região no Brasil.
* **RustFS:** armazenamento compatível com S3 que roda num contêiner Docker,
  usado no desenvolvimento local (substituiu a MinIO, que deixou de ser
  distribuída). É o "S3 de mentira" do computador do desenvolvedor.
* **Link temporário (URL pré-assinada):** endereço de download ou upload
  válido por poucos minutos, gerado pela aplicação depois de conferir a
  permissão. Quem recebe o link não precisa de senha, mas ele expira logo.
* **Upload direto do navegador:** o arquivo vai do computador do usuário
  direto ao armazenamento, sem passar pelo servidor da aplicação; evita o
  limite de ~4,5 MB por requisição das funções da Vercel.
* **Por que não guardar arquivos no banco:** deixa o banco lento, caro e
  com backups pesados.

## Modelo de permissões (ADR-0013)

* **Recurso e ação:** recurso é uma área do sistema (geralmente um item de
  menu, ex.: Documentos); ação é o que se faz nela (ver, criar, editar,
  excluir, baixar).
* **Matriz de permissões:** tabela recurso × ação com "sim" ou "não".
* **Perfil:** um nome para uma matriz (ex.: "Advisor"),
  criado e ajustado pelo administrador do tenant.
* **Perfil no tenant × perfil no processo:** o primeiro vale para telas
  gerais (cadastros, configurações); o segundo, para o que está dentro de
  um processo (no MNA, um deal).
* **Participação:** o vínculo "esta pessoa, neste processo, com este
  perfil, neste alcance".
* **Alcance:** a parte do processo onde a participação vale (o processo
  inteiro ou etapas/subetapas específicas).
* **Soma de permissões:** quem tem duas participações no mesmo lugar recebe
  tudo o que cada uma concede.
* **Negado por padrão:** o que não foi concedido está proibido; por isso
  somar nunca abre uma brecha.
* **Verificador único:** uma só função decide "pode ou não pode", usada
  igualmente por telas, API e MCP. Esconder um botão na tela é
  conveniência; a segurança está no verificador.
* **RBAC:** sigla em inglês para controle de acesso baseado em papéis
  (perfis); o modelo adotado é um RBAC configurável com escopo por recurso.
* **Lista de acesso (ACL) por item:** além do perfil, um item específico
  (ex.: uma versão de documento) pode ter sua própria lista de quem o vê.
  Ela só restringe: funciona como uma porta trancada dentro de uma sala em
  que a pessoa já podia entrar.
* **Onde os perfis nascem:** como num hospital, as funções (cirurgião,
  anestesista) são definidas uma vez pelo hospital (o tenant); em cada
  cirurgia (o deal) só se escolhe quem faz o quê. O crachá que dá acesso ao
  prédio e ao refeitório é o perfil do tenant.
* **Cache:** memória temporária de um resultado para não recalculá-lo.
  Rápido, mas, se não for apagado quando algo muda, pode manter um acesso
  já revogado; por isso as permissões são calculadas a cada requisição.

## E-mail (ADR-0014)

* **E-mail transacional:** enviado um a um, disparado por uma ação (convite,
  link mágico, aviso de pendência). Diferente de e-mail marketing (envio em
  massa).
* **Entregabilidade:** a capacidade de o e-mail chegar à caixa de entrada,
  e não ao spam.
* **SPF, DKIM e DMARC:** registros no DNS do domínio que provam aos
  provedores (Gmail, Outlook) que o e-mail saiu de um servidor autorizado e
  não foi adulterado. Sem eles, os e-mails tendem a cair no spam.
* **Mailpit:** "carteiro falso" que roda no Docker; captura todos os
  e-mails enviados no desenvolvimento e mostra numa página local, sem
  entregar a ninguém.
* **Resend:** serviço de envio moderno, com franquia gratuita; usado na
  demonstração.
* **Amazon SES:** serviço de envio da AWS, muito barato e com região em São
  Paulo; usado em produção. Começa em "modo de teste" (só envia a endereços
  verificados) até a AWS liberar.
* **React Email:** forma de escrever e-mails como componentes TypeScript,
  reaproveitando a marca e as cores do tenant.
* **Bounce:** devolução de um e-mail (endereço inexistente, caixa cheia).
  Endereços que devolvem com frequência são bloqueados para não prejudicar
  a reputação do domínio.
* **Envio em segundo plano:** a tela registra o pedido e segue; o e-mail é
  enviado logo depois por uma tarefa separada, que tenta de novo se falhar.

## Tarefas em segundo plano (ADR-0015)

* **Síncrono × assíncrono:** síncrono é quando o usuário espera a tarefa
  terminar; assíncrono é quando a tela responde na hora e a tarefa roda
  logo depois, mostrando o status (enviando → enviado → falhou).
* **Por que precisa de peça extra na Vercel:** as funções da Vercel nascem
  para atender um pedido e terminam; não há programa sempre ligado
  esperando tarefas.
* **Inngest:** serviço que funciona como gerente da fila e despertador.
  Recebe "execute a tarefa X para o convite 123", guarda, agenda e chama de
  volta a nossa aplicação na hora certa, repetindo se falhar. **Quem
  executa é o nosso código, na Vercel**; o Inngest não acessa nosso banco.
* **Fluxo:** MNA envia "convite 123" ao Inngest → Inngest chama o MNA →
  MNA lê o convite no nosso banco e envia o e-mail → MNA responde
  "concluído" ou "falhou" → se falhou, o Inngest tenta de novo depois.
* **Só identificadores:** pelo Inngest passam apenas números de
  referência e status, nunca nomes, e-mails ou documentos.
* **Etapas:** tarefas longas (ex.: exportar um deal em PDF) são divididas em
  partes; se uma parte falhar, retoma-se dali, sem refazer tudo.
* **Idempotência:** propriedade de uma tarefa que pode rodar duas vezes sem
  causar efeito duplicado (ex.: o convite não chega em dobro).
* **Cron / agendamento:** tarefa que roda sozinha em horários definidos
  (ex.: limpeza diária de auditoria vencida).

## Antivírus nos uploads (ADR-0016)

* **AWS GuardDuty Malware Protection:** antivírus da AWS que escaneia
  automaticamente cada arquivo que chega ao S3, sem servidor nosso, e marca
  o resultado. O arquivo não sai da AWS.
* **ClamAV:** antivírus gratuito e de código aberto; exige um servidor
  sempre ligado. É a alternativa se a produção sair da AWS.
* **Por que não VirusTotal:** os arquivos enviados ficam acessíveis à
  comunidade de segurança; documentos confidenciais vazariam.
* **Arquivo EICAR:** "vírus de mentira" padronizado pela indústria,
  totalmente inofensivo, que todo antivírus reconhece. Serve para testar o
  bloqueio sem risco.
* **Quarentena:** o arquivo suspeito fica guardado, mas inacessível.
* **Tipo real do arquivo:** todo formato tem uma "assinatura" nos primeiros
  bytes; conferi-la impede que um programa renomeado para `.pdf` passe.
* **Macros:** pequenos programas embutidos em planilhas e documentos
  (`.xlsm`, `.docm`). Úteis em modelos financeiros, mas podem esconder
  código malicioso; por isso aparecem com aviso.
* **Download como anexo:** o navegador salva o arquivo em vez de abri-lo
  dentro do sistema, evitando que algo execute no contexto da aplicação.

## Gestão de chaves (ADR-0017)

* **Chave de dados:** a que embaralha e desembaralha os campos sensíveis.
* **Chave mestra:** a que protege as chaves de dados.
* **Criptografia em envelope:** o dado vai num "envelope" trancado pela
  chave de dados; a chave de dados fica guardada trancada pela chave
  mestra; a chave mestra fica num cofre (KMS) de onde nunca sai.
* **AWS KMS:** o cofre de chaves da AWS. A aplicação pede "destranque esta
  chave de dados" e o KMS faz isso sem nunca revelar a chave mestra; todo
  pedido fica registrado.
* **Rotação:** troca periódica da chave. Cada dado leva a "etiqueta" da
  versão da chave usada, então dados antigos continuam legíveis.
* **Destruição criptográfica:** apagar a chave de um tenant torna ilegíveis
  todos os dados sensíveis dele, até em backups antigos que não podem ser
  editados.
* **Período de espera na exclusão:** no KMS, apagar uma chave leva de 7 a
  30 dias; nesse prazo, um engano pode ser desfeito.
* **Segredo × chave de criptografia:** segredos (senhas de serviços, chaves
  de API) dão acesso a serviços; chaves de criptografia protegem dados.
  Ambos ficam fora do repositório.

## Ferramentas de desenvolvimento (ADR-0018)

* **ORM:** camada que traduz o código TypeScript em comandos do banco e
  descreve as tabelas no próprio código. **Drizzle** é o escolhido.
* **Migração:** arquivo que registra cada mudança na estrutura do banco
  (nova tabela, nova coluna), aplicada em ordem em todos os ambientes.
* **shadcn/ui:** coleção de componentes de interface (botões, tabelas,
  diálogos) que são **copiados para dentro do projeto**, em vez de
  instalados como pacote fechado; por isso podem ser alterados livremente.
* **Tailwind CSS:** forma de estilizar a interface com classes curtas
  (ex.: espaçamentos, cores por tokens), muito usada com shadcn/ui.
* **Vitest:** executa testes automatizados de código (regras de negócio,
  permissões).
* **Playwright:** abre um navegador de verdade e simula um usuário
  clicando, para testar fluxos completos.
* **ESLint:** aponta problemas e violações de regras no código; aqui também
  verifica regras dos ADRs (ex.: proibição de cor fixa).
* **Prettier:** formata o código automaticamente, sempre no mesmo padrão.
* **pnpm:** instalador de bibliotecas (pacotes), mais rápido e econômico
  que o npm padrão.

## Identidade e vínculo com tenants (ADR-0019)

* **Conta (identidade):** quem a pessoa é na plataforma: e-mail, senha,
  2FA e passkey. Existe uma só por pessoa, como um documento de identidade.
* **Vínculo:** a ligação da conta com um tenant, como um crachá de cada
  prédio. Cada tenant tem o seu crachá, que pode ser revogado sem afetar
  os outros.
* **Convite:** link de uso único que permite criar a conta (ou usar a
  existente) e ativar o vínculo; guardamos só um "resumo embaralhado"
  (hash) do link, para que um vazamento do banco não revele convites
  válidos.
* **Sessão:** o "estou logado" guardado num cookie; aqui ela também
  registra o endereço onde nasceu e não vale em nenhum outro.

## Backup criptografado dos dados locais (adendo ao ADR-0002)

* **O que é:** um "cofre" num único arquivo (`backup/mna-backup.enc`) com o
  banco local, os arquivos enviados (fotos, documentos) e o `.env`. Quem abrir
  o GitHub vê só bytes embaralhados.
* **A tranca:** AES-256-GCM, o mesmo padrão usado por bancos. A senha não
  vira a chave diretamente: passa pelo *scrypt*, uma "moedora" lenta de
  propósito, que torna inviável testar milhões de senhas por tentativa e erro.
  O GCM também percebe se o arquivo foi alterado ou corrompido.
* **Onde fica (desde 2026-12-13):** fora do Git, numa pasta do Google Drive
  (`BACKUP_LOCAL_PASTA` no `.env`). Antes ficava no repositório, mas o Git
  guarda cada versão para sempre: como uma gaveta onde nada sai, o
  repositório só engordava (~74 MB a cada backup).
* **Versões e rotação:** cada backup é um arquivo novo
  (`mna-backup-AAAA-MM-DD-HHMM.enc`). A cada backup, o script faz a
  "faxina": guarda o mais recente de cada um dos últimos 7 dias e um por
  semana das 4 semanas anteriores, como as fotos de um álbum em que se
  guarda uma por dia da última semana e uma por semana do mês anterior.
* **Git LFS (descartado):** extensão do Git que guarda arquivos grandes num
  depósito à parte e deixa no repositório só um "recibo". Barato, mas apagar
  o que já foi para lá exige recriar o repositório.
* **Limpeza do histórico:** reescrever os commits antigos para tirar deles as
  cópias velhas do backup. Muda a "impressão digital" (hash) de todos os
  commits; por isso se guarda antes uma cópia completa do repositório.
* **Num computador novo:** instalar Git, Node, pnpm e Docker; `git clone` do
  repositório; `pnpm install`; `docker compose up -d`; instalar o Google
  Drive e esperar a pasta de backups sincronizar; no terminal, definir a
  senha (`$env:BACKUP_SENHA="..."`) e a pasta
  (`$env:BACKUP_LOCAL_PASTA="G:\..."`) no PowerShell; `pnpm backup:restaurar --
  --confirmar` (recria o `.env` e para); `pnpm db:preparar`; de novo `pnpm
  backup:restaurar -- --confirmar` (agora com o banco pronto);
  `pnpm db:migrar:teste`.

## Criptografia em envelope e índice cego (ADR-0017, adendo)

* **Envelope:** como um prédio. Cada tenant (apartamento) tem a sua chave,
  que tranca os dados dele (CPF, RG, cônjuge). As chaves dos apartamentos
  ficam guardadas trancadas num cofre na portaria: a **chave mestra**. Fora
  da produção o cofre é o `.env`; na produção, o AWS KMS, onde ninguém vê a
  chave mestra.
* **Destruição criptográfica:** jogar fora a chave de um apartamento torna
  ilegível tudo o que ela trancou, inclusive cópias antigas em backups.
* **Rotação:** chave nova para os dados novos; cada dado guarda a versão da
  chave que o trancou, então os antigos continuam abrindo.
* **Índice cego:** uma "impressão digital" do CPF (HMAC). Dois CPFs iguais
  dão a mesma impressão, então o sistema acha duplicados sem guardar o CPF
  legível; pela impressão não dá para voltar ao CPF.

## Internacionalização (ADR-0020)

* **Internacionalização (i18n):** preparar o sistema para vários idiomas.
  Em vez de escrever "Salvar" no código, a tela pede a chave
  `acoes.salvar`, e um arquivo por idioma diz o texto: `pt-BR.json` tem
  "Salvar"; `en.json` teria "Save". É como um cardápio com a mesma
  numeração em várias línguas: a cozinha (o código) só conhece o número.
* **next-intl:** a biblioteca que faz essa troca no Next.js, nas telas
  montadas no servidor e no navegador.
* **Intl:** recurso do próprio navegador e do Node que formata datas,
  números e moeda no jeito de cada país (18/11/2026 × 11/18/2026; 1.234,56 ×
  1,234.56).
* **Por que agora:** com o sistema ainda pequeno, mover os textos custa uma
  etapa; depois, custaria passar por centenas de arquivos.

## Leitura de documentos para cadastro (ADR-0021)

* **O que é:** você envia um PDF (por exemplo, o comprovante de CNPJ) e o
  sistema propõe a empresa, os sócios e os vínculos, para você conferir
  antes de gravar. É como um estagiário que lê o documento e preenche um
  rascunho: você revisa e assina embaixo.
* **Camada de texto do PDF:** PDFs gerados por computador (como o
  comprovante baixado do site da Receita) guardam o texto "por baixo" da
  imagem; é isso que o sistema lê. PDF escaneado é só uma fotografia da
  página, sem texto, e precisaria de **OCR** (reconhecimento de texto na
  imagem), que ficou para depois.
* **`unpdf`:** biblioteca que tira o texto do PDF no próprio servidor,
  sem enviar o arquivo a ninguém.
* **Dígito verificador:** os dois últimos números de CPF e CNPJ são
  calculados a partir dos outros; conferindo a conta, o sistema descarta
  números que só parecem CPF ou CNPJ.
* **Por que não IA agora:** a IA entenderia melhor contratos e
  escaneados, mas o documento (com CPF e RG) teria de ir para o servidor
  do provedor. O módulo já nasce preparado para receber essa opção.
* **Anexos criptografados (adendo ao ADR-0017):** cada anexo é trancado
  com a chave do tenant antes de ir para o armazenamento, como os campos de
  CPF e RG. Para baixar, o servidor confere a permissão, destranca e
  registra quem baixou.

## Busca por conteúdo dos documentos (ADR-0022)

* **Extrair o texto:** quando um arquivo é enviado, o servidor "lê" o que
  está escrito nele (PDF com texto, Word, Excel, CSV, TXT) e guarda esse
  texto no banco. O arquivo original continua no armazenamento.
* **Índice de busca (busca textual completa do PostgreSQL):** é como o
  índice remissivo no fim de um livro: em vez de ler todos os documentos a
  cada busca, o banco já sabe em quais aparece cada palavra. Em português,
  ele entende que "multas" e "multa" são a mesma palavra e ignora acentos.
* **Visibilidade:** o índice acha os candidatos; depois a aplicação mostra
  só as versões que a pessoa pode ver, pelas mesmas regras da lista de
  documentos.
* **Escaneados:** um PDF que é só a foto de um papel não tem texto por
  baixo; para buscá-lo seria preciso "ler a imagem" (OCR), que fica para
  depois.


## Paleta "2 bases + 1 acento" (ADR-0010, adendo de 2026-11-23)

Regra de design para escolher as cores de uma marca. **Duas cores de base**
que combinam entre si dão o clima e ocupam quase toda a tela: o neutro claro
(fundos e cartões, ~60%) e a cor da marca (menu, links e botões comuns,
~30%). **Uma cor de acento**, do lado oposto da roda de cores, aparece em no
máximo 10% da tela e só no que deve ser clicado, como o botão "Novo
negócio". Analogia: terno azul-marinho com camisa branca (as bases) e uma
gravata laranja (o acento). Sem a gravata o conjunto fica correto, porém
esquecível; com tudo laranja, cansa.

As **cores de situação** (vermelho, amarelo e verde dos prazos) não fazem
parte da marca: são iguais em todos os tenants para que "vermelho = vencido"
signifique sempre a mesma coisa, e sempre vêm acompanhadas de texto, para
quem não distingue cores.


## IA externa, etapa 1 (ADR-0023)

* **IA externa:** um serviço na nuvem (aqui, o Claude, da Anthropic) que
  entende perguntas em português. O sistema manda a pergunta e a IA pede
  consultas ao sistema ("liste os negócios abertos", "mostre as ofertas do
  negócio X"), como um assistente que pede relatórios a quem tem a chave do
  arquivo. Ela nunca entra no banco: só recebe o que o sistema entrega.
* **Ferramentas (tool use):** são as consultas que a IA pode pedir. Cada uma
  chama os mesmos serviços das telas, com as permissões de quem perguntou,
  então a IA nunca vê mais do que a pessoa.
* **Lista fechada de campos:** cada consulta entrega só campos escolhidos um
  a um (codinome, datas, prazos, valores). É o contrário de "mandar tudo e
  apagar o que é sensível": o que não está na lista não sai.
* **Apelidos (pseudonimização):** nomes de pessoas, empresas, compradoras e
  documentos saem como "[Pessoa 1]", "[Compradora 2]". A tabela que liga o
  apelido ao nome fica só na memória do servidor durante a pergunta; quando
  a resposta volta, o sistema troca os apelidos pelos nomes antes de mostrar.
  Analogia: o jornalista que publica "a fonte A disse…" e guarda na gaveta
  quem é a fonte A.
* **Motor local:** a resposta por palavras-chave, sem IA, que já existia.
  Continua de reserva: sem chave, tenant desligado, limite diário atingido
  ou provedor fora do ar.
* **Porta única:** o Ctrl K continua achando nomes e páginas na hora, sem
  IA. Quando o texto parece uma pergunta, aparece "Perguntar ao sistema",
  que usa a IA.

* **Etapa 1,5 (adendo de 2026-12-01):** um passo a mais, pequeno, entre a
  etapa 1 (só números e codinomes) e a etapa 2 (tudo). O texto do e-book
  teaser, que já é feito para circular sem revelar a empresa, pode ir à IA
  para ela propor o OnePager (o resumo de uma página). Antes de sair, o
  sistema troca os nomes que conhece (empresas, pessoas, compradoras) por
  apelidos e mascara CPF, CNPJ, e-mail e telefone; quando a proposta volta,
  desfaz a troca. Analogia: mandar um texto para revisão externa com os
  nomes tarjados e uma legenda que só o escritório guarda. Quem gera
  confirma antes, vendo o aviso do que vai sair, e sempre revisa a proposta.
* **Consumo da IA (tokens):** a IA cobra por "tokens", pedaços de palavra
  (em português, cerca de 3 a 4 letras cada). Cada chamada informa quantos
  tokens entraram (o texto enviado), quantos saíram (a resposta) e quantos
  vieram do "cache" (texto repetido, mais barato). O sistema guarda esses
  números por escritório, sem o conteúdo, e multiplica pela tabela de
  preços do modelo para mostrar um **custo estimado** do dia e do mês. É
  uma estimativa: a conta oficial é a do provedor.


## Assinatura eletrônica (ADR-0024)

* **Plataforma de assinatura:** um serviço na internet (aqui, a ZapSign)
  que manda o documento por e-mail a cada signatário, registra quem
  assinou, quando e de onde, e devolve o PDF assinado com essas provas.
* **Ambiente de teste (sandbox):** uma cópia da plataforma para ensaiar.
  Funciona igual, mas o documento não tem valor jurídico e não custa nada.
  É o "ensaio geral" antes da estreia.
* **Token:** uma senha longa que a plataforma gera para a aplicação falar
  com ela em nome do escritório. Fica guardado criptografado com a chave do
  escritório e nunca aparece de novo na tela.
* **Aviso automático (webhook):** a plataforma "toca a campainha" da
  aplicação quando alguém assina. Como qualquer um poderia tocar essa
  campainha, a aplicação não acredita no recado: ela mesma pergunta à
  plataforma, com o token, qual é a situação.
* **Módulo único:** as telas pedem "envie para assinatura" sem saber qual
  plataforma está por trás, como uma tomada que aceita aparelhos de
  marcas diferentes. Trocar de plataforma é ligar outro aparelho.


## Editor completo de tema (ADR-0025)

* **Token de cor:** um "nome de papel" para uma cor (fundo, texto, botão
  principal), em vez da cor em si. As telas pedem "a cor do texto" e o
  tema de cada escritório responde qual é. Mudar o tema é trocar as
  respostas, sem mexer nas telas.
* **Contraste (WCAG AA):** a diferença de luminosidade entre o texto e o
  fundo, numa escala de 1:1 (igual) a 21:1 (preto no branco). Texto precisa
  de pelo menos 4,5:1 para ser lido com conforto; bordas de campos, 3:1. O
  editor calcula isso e não deixa salvar combinações ilegíveis.

## Edição de DOCX no navegador (ADR-0026)

* **OnlyOffice Docs:** um "Word" que roda num servidor e aparece dentro da
  página. A aplicação entrega o arquivo ao editor e recebe de volta a
  versão editada.
* **Servidor próprio (Docker):** o editor roda num contêiner, uma "caixa"
  com tudo o que ele precisa, no nosso computador ou num servidor nosso. O
  documento não vai para empresas de terceiros.
* **Token assinado (JWT):** um bilhete com carimbo que só quem tem o
  segredo consegue produzir. Aplicação e editor conferem o carimbo em cada
  troca, então ninguém de fora consegue fingir ser o editor.


## Templates com tags (ADR-0027)

* **Tag:** um marcador no texto do modelo, como {{negocio.codinome}}, que o
  sistema troca pelo dado real na hora de gerar. É o "Prezado(a) ____" de um
  formulário, só que preenchido sozinho.
* **Repetição:** um trecho entre {{#vendedoras}} e {{/vendedoras}} se repete
  uma vez para cada vendedora, como as linhas de uma tabela.
* **docxtemplater:** a biblioteca que abre o Word, acha as tags (mesmo quando
  o Word as guarda em pedaços) e escreve os dados no lugar, sem mexer na
  formatação.
* **Registro de base:** ao subir um documento já preenchido de um negócio, o
  sistema reconhece no texto os dados daquele negócio e propõe trocá-los
  pelas tags; você confirma cada troca.
* **Tag de CPF restrita (ADR-0007, adendo de 2026-12-02):** o CPF fica
  trancado no banco, mas um contrato real precisa dele escrito. Por isso
  existe uma tag de CPF, só nos templates de contrato. É como entregar a
  chave do cofre só a quem tem autorização: sem a permissão, o campo sai em
  branco e a tela avisa; com ela, o sistema destranca o CPF só na hora de
  gerar, anota no registro quem viu (sem o número) e o documento pronto fica
  guardado só para quem o gerou.


## OAuth no MCP (ADR-0028)

* **OAuth:** um jeito de um aplicativo (o claude.ai, por exemplo) acessar
  o sistema em seu nome sem receber a sua senha. Você entra no sistema,
  vê o pedido ("o Claude quer ler seus negócios") e autoriza; o aplicativo
  recebe um "crachá" (token) temporário, que só abre o que você pode ver e
  que você pode cancelar quando quiser. É como dar ao manobrista a chave
  que só liga o carro, não a que abre o porta-malas.
* **PKCE e registro dinâmico:** detalhes do OAuth que o MCP exige para
  que qualquer assistente compatível se conecte com segurança, sem cadastro
  manual prévio.

## OCR local (ADR-0029)

* **OCR:** "reconhecimento óptico de caracteres": o computador olha uma
  imagem (a foto de um contrato, um PDF escaneado) e escreve o texto que
  enxerga. Sem isso, um escaneado é só uma fotografia: não dá para buscar
  uma palavra nele.
* **Tesseract:** o programa de OCR de código aberto mais conhecido. Usamos
  a versão que roda dentro do próprio servidor da aplicação (tesseract.js,
  em WebAssembly, um formato que roda programas prontos sem instalar nada
  no sistema). O arquivo não sai da nossa infraestrutura.
* **Pacote de idioma:** o Tesseract precisa de um "dicionário" do idioma
  para acertar acentos e palavras. O de português vem junto com o projeto,
  então nada é baixado durante o uso.
* **Em segundo plano, uma vez:** ler uma página leva alguns segundos. Por
  isso a leitura roda por uma tarefa do Inngest depois do envio, uma vez
  por arquivo, e o texto fica guardado. É como mandar digitar um papel: se
  já foi digitado, ninguém digita de novo.
* **PDF escaneado:** cada página costuma ser uma imagem colada numa folha
  de PDF. O sistema tira essa imagem de cada página e lê; não precisa
  "fotografar" a página de novo.
* **Erros de leitura:** o OCR confunde letras parecidas (0 e O, 1 e l). Por
  isso nunca decide sozinho: o cadastro é sempre conferido por você e a
  anonimização, em imagem, só avisa que achou nomes de clientes.

## Leitura por IA com máscara (ADR-0030)

* **Mascarar:** antes de mandar o texto à IA, o sistema troca cada CPF, RG,
  telefone etc. por uma etiqueta, como `[CPF_1]`. É como entregar uma cópia
  do documento com os números tapados com fita: a IA entende quem é sócio e
  com que participação, mas não vê os números. Na volta, o sistema tira a fita
  e põe os números de novo, só dentro do servidor.
* **Duas chaves:** a administração da plataforma liga primeiro (quando o
  contrato com o provedor está assinado) e só depois o escritório pode ligar.

## Busca por assunto (ADR-0031)

* **Embedding:** uma lista de números que resume o sentido de um trecho de
  texto. Trechos com o mesmo assunto têm números parecidos, mesmo com
  palavras diferentes; é como uma impressão digital do significado.
* **pgvector:** extensão do Postgres que guarda essas listas e acha as mais
  parecidas rapidamente.
* **Transformers.js:** biblioteca que roda modelos de IA pequenos dentro do
  próprio servidor Node, sem mandar nada para fora.

## Textos e remetente dos e-mails (ADR-0032)

* **DNS:** a "lista telefônica" de um domínio. Diz, por exemplo, qual
  servidor recebe os e-mails do escritório (registro MX) ou para onde um
  nome aponta (CNAME). Quem administra o domínio edita essa lista no painel
  do registro (Registro.br, Cloudflare etc.).
* **DKIM:** uma assinatura digital colada em cada e-mail. O serviço de envio
  assina com uma chave; o DNS do domínio publica como conferir a assinatura.
  Quem recebe confere e sabe que o e-mail veio mesmo de quem diz. É como o
  selo de um cartório no envelope.
* **SPF:** lista, no DNS, dos servidores autorizados a enviar e-mail pelo
  domínio. Aqui não é preciso mexer no SPF do escritório: a assinatura DKIM
  basta.
* **DMARC:** regra, no DNS, do que fazer com e-mail que diz vir do domínio
  mas não passa na conferência (`p=none` só observa; `p=reject` recusa).
* **Por que não o servidor de e-mail do escritório (SMTP):** seria preciso
  guardar a senha do e-mail dele, e a entrega e o registro do que saiu
  ficariam fora do nosso controle.

## Lista de IPs do escritório (ADR-0033)

* **Endereço IP:** o "número de telefone" de onde vem cada acesso à
  internet. Um escritório com internet de IP fixo sai sempre pelo mesmo
  número; a VPN do escritório faz quem está em casa sair por ele também.
* **Faixa (`/prefixo`):** um bloco de números seguidos, como "todos os
  ramais de 200 a 299". `203.0.113.0/24` cobre de 203.0.113.0 a
  203.0.113.255. Quanto menor o número depois da barra, maior o bloco.
* **IPv4 e IPv6:** dois formatos de endereço; o IPv6 é o mais novo e longo
  (ex.: `2001:db8::1`). A lista aceita os dois.
* **Por que por perfil:** a equipe interna tem perfis próprios; marcando o
  perfil, todos que o recebem ficam presos à rede, sem lembrar de marcar
  pessoa por pessoa. Compradores e assessores, com outros perfis, não são
  afetados.
* **Por que o IP pode ser forjado fora da hospedagem:** o endereço chega num
  cabeçalho preenchido pelo proxy da hospedagem. Sem esse proxy, o próprio
  cliente pode escrever qualquer número ali; por isso a lista é uma camada a
  mais, não substitui senha e segundo fator.

## Produção restrita em servidor gratuito (ADR-0034)

* **Máquina virtual (VM):** um computador "alugado" dentro de um data
  center, que acessamos pela internet. A Oracle oferece uma de graça, sem
  prazo ("Always Free"), em São Paulo. Analogia: uma sala grande cedida de
  graça; a limpeza e a manutenção ficam por nossa conta.
* **Contêiner:** uma "caixa" com o programa e tudo de que ele precisa,
  que roda igual no computador local e no servidor. Na v0 são três: a
  aplicação, o antivírus e o servidor web.
* **Servidor web com HTTPS automático (ex.: Caddy):** a "portaria" que
  recebe os acessos, pede e renova sozinha os certificados do cadeado do
  navegador e encaminha cada endereço (console, tenant) para a aplicação.
* **ClamAV:** antivírus gratuito, de código aberto, que roda na própria
  máquina; baixa as listas de vírus novas várias vezes por dia.
* **Atualização automática de segurança (unattended-upgrades):** recurso
  do Linux que instala sozinho, todo dia, só as correções de segurança do
  sistema, e reinicia de madrugada quando preciso.
* **Dependabot:** robô gratuito do GitHub que avisa quando um pacote ou
  imagem usado pelo projeto tem correção de segurança e já abre o pedido
  de atualização, para testarmos antes de publicar.
* **Monitor de disponibilidade:** serviço gratuito que acessa o site a
  cada poucos minutos e manda e-mail se ele sair do ar.

### Conta da AWS: cadastro padrão × "AWS (new)"; plano da conta × plano de suporte (adendo de 2026-12-08)

* **"AWS (new)"** é uma modalidade simplificada de conta: a AWS escolhe a
  região pelo país do endereço (Brasil → Ohio, nos EUA) e não deixa trocar.
  O **cadastro padrão** dá a conta completa, com seletor de região e São
  Paulo. É como alugar um apartamento mobiliado num bairro escolhido pela
  imobiliária × escolher o bairro.
* **Plano da conta** (gratuito ou pago) diz como o uso é cobrado: o gratuito
  usa créditos por até 6 meses; o pago não tem mensalidade, cobra só o que
  for usado.
* **Plano de suporte** (Básico, Developer, Business...) é atendimento
  técnico por chamado. O Básico é gratuito e basta; os outros (a partir de
  US$ 29/mês) não são necessários.
