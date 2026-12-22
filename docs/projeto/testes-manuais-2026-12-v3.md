# Roteiro de testes manuais (dezembro de 2026, versão 5 de 16/12)

Antes de começar:

- Serviços: `docker compose up -d` (com o Docker Desktop aberto). Aplicação: `pnpm.cmd dev` numa aba própria do terminal.
- Lado vendedor: seu usuário em `bt.localhost:3000`. Lado comprador e usuário comum: usuários fictícios (ex.: `comprador-a@teste.com.br`, `vendedor@teste.com.br`) numa janela InPrivate, com "Modo desenvolvimento: entrar só com e-mail" (troque o e-mail que vem preenchido).
- E-mails chegam no Mailpit (`http://localhost:8025`).
- Nos escritórios que já existem (BT e "exemplo"), marque à mão em **Usuários e acesso → Perfis** as ações novas dos perfis (ex.: "Documentos × enviar para fora" e "Empresas e pessoas × atender titular (LGPD)").
- Marque ☑ o que passou; anote o que falhou, com print.

Versão limpa de 2026-12-16: só o que falta testar, com os blocos renumerados. Os itens aprovados ficam em `testes-manuais-2026-12-v1.md` (inclusive o bloco 4 da versão anterior, Mensagens e e-mails, concluído em 16/12).

## 1. Trocar a senha SMTP do SES, as chaves do Inngest e o segredo do editor

Esses três valores apareceram numa conversa com o Claude (22/12, ao ler o
terminal com o `.env.producao` aberto). Trocar os três e apagar os antigos.
Em cada passo, o valor novo vai no `.env.producao` da máquina e na anotação
do Bitwarden. Para editar o arquivo:
`ssh -i C:\Users\suporte\.ssh\mna-v0 ubuntu@147.15.85.94` e
`nano /opt/mna/.env.producao` (Ctrl+W procura; Ctrl+O, Enter e Ctrl+X
salvam e saem).

- [ ] **Senha SMTP do SES (AWS):**
  1. No console da AWS, região **América do Sul (São Paulo)**, abra
     **Amazon SES › SMTP settings › Create SMTP credentials**. Aceite o nome
     sugerido e clique em **Create user**.
  2. A AWS mostra **uma vez** o "SMTP user name" e a "SMTP password":
     baixe o arquivo ou copie os dois.
  3. No `.env.producao`, troque `SMTP_USUARIO` e `SMTP_SENHA` pelos
     novos e reinicie a aplicação (comando abaixo).
  4. Teste: no DRW, peça "Receber link de acesso por e-mail" com o seu
     usuário e veja se o e-mail chega.
  5. Só depois do teste, em **IAM › Usuários**, abra o usuário SMTP antigo
     (a chave de acesso começa com `AKIAX7SG`) › **Credenciais de
     segurança** › desative e depois exclua essa chave de acesso (ou exclua
     o usuário antigo inteiro, se só servia para isso).
- [ ] **Chaves do Inngest** (app.inngest.com, ambiente **Production**):
  1. **Chave de eventos:** em **Manage › Event Keys**, crie uma chave
     nova, copie e troque `INNGEST_EVENT_KEY` no `.env.producao`.
  2. **Chave de assinatura:** em **Manage › Signing Key**, use **"Create
     new signing key"** (ou "Rotate key"). O Inngest passa a ter a chave
     nova e mantém a antiga por um tempo. Troque `INNGEST_SIGNING_KEY` pela
     nova e acrescente a linha `INNGEST_SIGNING_KEY_FALLBACK=` com a antiga,
     para não perder tarefas em andamento durante a troca.
  3. Reinicie a aplicação (comando abaixo) e, no painel do Inngest, clique
     em **"Resync"** no app.
  4. Teste: envie um documento no DRW e veja, em **Runs** no Inngest, as
     execuções terminando com sucesso.
  5. No Inngest, conclua a troca (**"Activate"**/remover a chave antiga, o
     nome do botão pode variar) e apague a chave de eventos antiga. No
     `.env.producao`, apague a linha `INNGEST_SIGNING_KEY_FALLBACK` e
     reinicie de novo.
- [ ] **Segredo do editor de Word** (combinado entre a aplicação e o
  OnlyOffice; não existe em painel externo):
  1. Na máquina, gere um segredo novo:
     `openssl rand -base64 32 | tr -d '/+='`
  2. No `.env.producao`, troque `EDITOR_DOCX_SEGREDO` pelo valor gerado.
  3. Reinicie **a aplicação e o editor juntos** (os dois precisam do mesmo
     segredo):
     `cd /opt/mna && docker compose -f deploy/docker-compose.producao.yml --env-file .env.producao up -d --force-recreate aplicacao editor-docx`
  4. Teste: no DRW, abra um Word no editor, altere e salve; deve virar
     uma versão nova no data room. (Quem estiver com um Word aberto no
     momento da troca perde a edição não salva: faça fora do horário de
     uso.)

Reiniciar só a aplicação, depois de mudar o `.env.producao` (dentro da
máquina):
`cd /opt/mna && docker compose -f deploy/docker-compose.producao.yml --env-file .env.producao up -d --force-recreate aplicacao`
