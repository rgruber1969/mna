# Roteiro de testes manuais (dezembro de 2026, versão 5 de 16/12)

Antes de começar:

- Serviços: `docker compose up -d` (com o Docker Desktop aberto). Aplicação: `pnpm.cmd dev` numa aba própria do terminal.
- Lado vendedor: seu usuário em `bt.localhost:3000`. Lado comprador e usuário comum: usuários fictícios (ex.: `comprador-a@teste.com.br`, `vendedor@teste.com.br`) numa janela InPrivate, com "Modo desenvolvimento: entrar só com e-mail" (troque o e-mail que vem preenchido).
- E-mails chegam no Mailpit (`http://localhost:8025`).
- Nos escritórios que já existem (BT e "exemplo"), marque à mão em **Usuários e acesso → Perfis** as ações novas dos perfis (ex.: "Documentos × enviar para fora" e "Empresas e pessoas × atender titular (LGPD)").
- Marque ☑ o que passou; anote o que falhou, com print.

Versão limpa de 2026-12-16: só o que falta testar, com os blocos renumerados. Os itens aprovados ficam em `testes-manuais-2026-12-v1.md` (inclusive o bloco 4 da versão anterior, Mensagens e e-mails, concluído em 16/12).

## 1. Segurança (revisão manual)

Com dois usuários fictícios com perfis diferentes:

- [ ] **Isolamento:** trocar o endereço para `bt.localhost:3000` pede login de novo e não mostra dados do outro escritório.
- [ ] **IDOR:** link de negócio, documento ou contrato que o outro usuário não vê dá "não encontrado".
- [ ] **Permissões:** o perfil restrito não vê nem usa botões sem permissão (criar, editar, excluir, baixar).
- [ ] **Data room:** arquivo recém-enviado não baixa antes de ficar "Disponível".
- [ ] **Dados pessoais:** CPF, RG e salário mascarados para quem não vê dado sensível, também na API (`/api/docs`, chave do "exemplo").
- [ ] **MCP:** sem token, `/api/mcp` recusa; com token, só lê.

## 2. Testar em produção (v0, tenant `drw`)

Em `https://drw.mna.rgruber.com.br`, com dados fictícios. Você faz nas
telas; o Claude confere por trás (registro da máquina e execuções no Inngest)
e gera o arquivo EICAR na hora.

- [ ] envia um documento qualquer e vê se chega a "Disponível";
- [ ] envia o arquivo de teste EICAR e vê se é bloqueado;
- [ ] abre e salva um Word no editor;
- [ ] usa "Melhorar a resposta com IA";
- [ ] depois apaga esses dados.

### Login com Google e Microsoft (em produção)

- [ ] **Google e Microsoft** (no ambiente publicado com HTTPS, a v0, decidido em 2026-12-11: o Google recusa `http://...localhost`; o endereço de retorno é `https://drw.mna.rgruber.com.br/api/auth/callback/<provedor>`, um por escritório): entrar com as credenciais reais. Antes, uma vez só (gratuito; passo a passo completo em `autenticacao-e-sessao.md`, "Passo a passo: criar os aplicativos"):
  - [ ] **Google** (console.cloud.google.com): projeto; tela de consentimento tipo **Externo**, escopos básicos, publicada ("Em produção"); credencial "ID do cliente OAuth" tipo **Aplicativo da Web** com o endereço de retorno `https://drw.mna.rgruber.com.br/api/auth/callback/google` (e o de cada escritório); copiar para `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`;
  - [ ] **Microsoft** (entra.microsoft.com): "Registros de aplicativo → Novo registro", contas de qualquer diretório e pessoais, plataforma **Web** com `https://drw.mna.rgruber.com.br/api/auth/callback/microsoft`; copiar o ID do aplicativo para `MICROSOFT_CLIENT_ID`, criar um segredo e copiar o **Valor** para `MICROSOFT_CLIENT_SECRET` (anotar o vencimento); `MICROSOFT_TENANT_ID` vazio;
  - [ ] "Confirme que é você" com quem entra só com Google ou Microsoft, sem senha nem 2FA: recebe a orientação de cadastrar passkey ou autenticador;
  - [ ] pôr as variáveis no `.env.producao` da máquina e publicar de novo (`deploy/atualizar.sh`, só quando o responsável pedir).

## 3. Testes no celular (por último)

Depois da v0 no ar: o celular só alcança o sistema com endereço público (o
`localhost` existe só no computador).

- [ ] **Senha errada de outro endereço:** com a conta bloqueada por senha errada no computador, o celular **no 4G** (fora do Wi-Fi) entra normalmente: o bloqueio vale para a combinação conta + endereço de rede, para ninguém trancar a conta de outra pessoa de propósito.
- [ ] **Tour guiado no celular:** cartão no rodapé e gaveta do menu aberta nos passos do menu.
