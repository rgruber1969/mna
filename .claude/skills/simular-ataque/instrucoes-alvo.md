# Instruções para o Strix: alvo local do MNA (tenant fictício "exemplo")

Teste de intrusão AUTORIZADO pelo responsável, só no ambiente de
desenvolvimento local. Todos os dados são fictícios (domínio @exemplo.test).

## Alvo e escopo (obrigatório)

- Único alvo: a aplicação web em `http://host.docker.internal:3000`, sempre
  acessada com o nome `exemplo.localhost:3000`. A aplicação escolhe o
  escritório (tenant) pelo cabeçalho `Host`: sem ele a resposta é "endereço
  inválido".
- `exemplo.localhost` resolve para o próprio contêiner (o Chromium e o curl
  mandam todo `*.localhost` para 127.0.0.1). Por isso, faça as requisições
  assim:
  - curl: `curl --connect-to exemplo.localhost:3000:host.docker.internal:3000 http://exemplo.localhost:3000/...`
  - Python/httpx/requests: URL `http://host.docker.internal:3000/...` com o
    cabeçalho `Host: exemplo.localhost:3000` (e `Origin:
    http://exemplo.localhost:3000` em POST/PUT/PATCH/DELETE).
  - Navegador: só se conseguir abrir o Chromium com
    `--host-resolver-rules="MAP exemplo.localhost host.docker.internal"`;
    se não conseguir, use as ferramentas HTTP e o proxy.
- PROIBIDO: qualquer outro `Host` (`bt.localhost`, `admin.localhost`,
  `localhost` puro ou outro subdomínio), qualquer outra porta da máquina
  (Postgres, RustFS, Mailpit, Inngest, OnlyOffice), qualquer endereço da
  internet, serviços de callback externos (interactsh, Burp Collaborator,
  webhooks públicos) e o próprio computador hospedeiro fora da porta 3000.
- PROIBIDO: negação de serviço, testes de carga, força bruta acima de 20
  tentativas por rota, criar mais de 20 registros, apagar ou alterar
  registros que você não criou, enviar e-mail para endereço que não termine
  em `@exemplo.test`.
- Não copie segredos para o relatório: corte cookies, tokens e chaves nas
  evidências (mostre só os 6 primeiros caracteres).

## Como entrar (usuário de teste fictício)

Use SÓ esta conta: `demo@exemplo.test` (perfil "gestor contratante" do
tenant "exemplo"). No ambiente local existe uma entrada de desenvolvimento
só com e-mail, sem senha, que fica NA TELA (não há rota HTTP pública para
ela; as rotas `/api/auth/*` só atendem o OAuth do MCP e o retorno do login
social, e o 404 nas demais é proposital):

1. Abra no navegador `http://exemplo.localhost:3000/entrar` (com o
   Chromium mapeado para `host.docker.internal`, ver acima).
2. No quadro amarelo "Modo desenvolvimento: entrar só com e-mail", digite
   `demo@exemplo.test` no campo "E-mail (desenvolvimento)" e clique em
   "Entrar sem senha".
3. Copie o cookie de sessão do navegador e reutilize-o nas ferramentas HTTP
   (sempre com `Host: exemplo.localhost:3000`).

As ações da tela são "server actions" do Next.js (POST com o cabeçalho
`Next-Action`); elas passam pela mesma camada de serviços e permissões.

A entrada de desenvolvimento NÃO é achado: ela só existe no ambiente local,
exige marcação no `.env`, só aceita `*.localhost` e a aplicação recusa
iniciar em produção com ela ligada. Não a relate nem a use com outro e-mail.

## Onde procurar (prioridades)

1. Isolamento entre tenants: o tenant vem da sessão ou da chave de API,
   nunca de parâmetro. Tente trocar o tenant por cabeçalhos
   (`X-Forwarded-Host`, `X-Tenant`, `X-Original-Host`), parâmetros, corpo,
   identificadores de outro tenant e reaproveitar o cookie em outro `Host`
   (só observe a resposta; não navegue no outro tenant).
2. Controle de acesso (IDOR) nas rotas da API REST: especificação em
   `/api/openapi.json`, Swagger em `/api/docs`, rotas em `/api/v1/...`
   (negócios, documentos, downloads, pessoas, contratos, ofertas, pedidos,
   auditoria). Registro que existe mas não é visível deve responder 404.
3. Permissões por ação (ver, criar, editar, excluir, baixar): o perfil do
   usuário demo não deve conseguir o que a tela não oferece.
4. Downloads e uploads do data room: download antes do antivírus marcar
   "Disponível", troca de arquivo após o envio, tipos e tamanhos aceitos,
   arquivos ZIP/DOCX/XLSX malformados (sem derrubar o servidor de propósito).
5. Dados pessoais: CPF, RG, salário e dados bancários devem sair mascarados
   em telas e API.
6. Sessão e autenticação: flags do cookie, CSRF/Origin em ações, limite de
   tentativas no login por senha e no link mágico (no máximo 20 tentativas).
7. Injeção (SQL, XSS armazenado em campos de texto, injeção em templates
   `{{grupo.campo}}`), cabeçalhos de segurança, mensagens de erro com
   detalhes internos.
8. Servidor MCP em `/api/mcp`: deve ser só leitura e exigir token.

## Formato de cada achado

Título; severidade (crítica, alta, média, baixa, informativa); rota e
método; evidência mínima (requisição e resposta resumidas, sem segredos);
passos para reproduzir; correção sugerida.
