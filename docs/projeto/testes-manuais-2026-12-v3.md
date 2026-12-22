# Roteiro de testes manuais (dezembro de 2026, versão 5 de 16/12)

Antes de começar:

- Serviços: `docker compose up -d` (com o Docker Desktop aberto). Aplicação: `pnpm.cmd dev` numa aba própria do terminal.
- Lado vendedor: seu usuário em `bt.localhost:3000`. Lado comprador e usuário comum: usuários fictícios (ex.: `comprador-a@teste.com.br`, `vendedor@teste.com.br`) numa janela InPrivate, com "Modo desenvolvimento: entrar só com e-mail" (troque o e-mail que vem preenchido).
- E-mails chegam no Mailpit (`http://localhost:8025`).
- Nos escritórios que já existem (BT e "exemplo"), marque à mão em **Usuários e acesso → Perfis** as ações novas dos perfis (ex.: "Documentos × enviar para fora" e "Empresas e pessoas × atender titular (LGPD)").
- Marque ☑ o que passou; anote o que falhou, com print.

Versão limpa de 2026-12-16: só o que falta testar, com os blocos renumerados. Os itens aprovados ficam em `testes-manuais-2026-12-v1.md` (inclusive o bloco 4 da versão anterior, Mensagens e e-mails, concluído em 16/12).

## 1. Testar em produção (v0, tenant `drw`)

Em `https://drw.mna.rgruber.com.br`, com dados fictícios e um negócio só de
teste (ex.: codinome "Teste produção"), para apagar tudo no fim. Aprovados em
22/12 (ver v1): documento até "Disponível", EICAR bloqueado e login com Google
e Microsoft.

- [ ] **Abrir e salvar um Word no editor:**
  1. No negócio de teste, aba **Documentos**, envie um arquivo Word
     (`.docx`) qualquer, sem dados reais, e espere ficar disponível (o
     antivírus confere antes). Não há rótulo "Disponível": enquanto não
     está, aparece em amarelo, abaixo da versão, "envio não concluído" (ou
     outro motivo); disponível, o aviso some e aparecem os botões da versão
     (baixar, editar etc.).
  2. Abra o detalhamento do documento (▸ ao lado do nome) e, na linha da
     versão, clique no **2º ícone, "Editar no navegador"** (passe o mouse
     para ver o nome): abre uma aba com o editor de Word (a primeira
     abertura pode levar alguns segundos).
  3. Altere um trecho do texto e clique no **botão de salvar do editor**
     (disquete, no canto superior esquerdo), ou feche a aba do editor.
  4. Volte à aba **Documentos** e recarregue a página: o documento tem uma
     **versão nova** (abra o ▸ da linha para ver as versões), que também
     passa pelo antivírus antes de liberar o download.
  5. Baixe a versão nova e confira que a alteração está lá.
- [ ] **"Melhorar resposta com IA"** (a IA externa está ligada no DRW):
  1. Pressione **Ctrl K** (ou clique na busca da barra superior) e abra
     **"Pergunte ao sistema"**.
  2. Faça uma pergunta, por exemplo "Quais negócios estão atrasados?" ou
     "Quais são as minhas tarefas?": a primeira resposta vem do motor
     local, sem sair do sistema.
  3. Clique em **"Melhorar resposta com IA"**: a resposta é reescrita
     pela IA externa (CPF, CNPJ, e-mail e telefone mascarados e nomes
     trocados por apelidos; documentos nunca são enviados).
  4. Confira que a resposta faz sentido e não mostra apelidos estranhos no
     lugar dos nomes (os apelidos voltam para os nomes reais na tela).
  5. No console (`https://admin.mna.rgruber.com.br`), em **Inteligência
     artificial**, confira que o uso apareceu para o DRW (chamadas e
     custo).
- [ ] **Apagar os dados do teste:**
  1. Em cada documento do negócio de teste, abra o ▸ e **exclua as
     versões** (a exclusão só vale nas primeiras horas depois do envio,
     prazo em Configurações → Prazos, e se ninguém além de você baixou;
     excluir a única versão apaga o documento). As suas próprias baixadas
     não impedem.
  2. Apague também tarefas e mensagens criadas no teste, se houver.
  3. Na aba **Resumo** do negócio, clique em **"Excluir negócio"** e
     confirme (pede "Confirme que é você"). Se recusar por ainda ter
     conteúdo, ou se o prazo de exclusão das versões já passou, **encerre**
     o negócio no lugar de excluir.
  4. Exclua as empresas e pessoas fictícias criadas para o teste, em
     **Cadastros**.
  5. A auditoria continua com os registros: é o esperado.

## 2. Testes no celular (por último)

Em `https://drw.mna.rgruber.com.br` (o celular só alcança o sistema pelo
endereço público; o `localhost` existe só no computador). Use um usuário de
teste do DRW, não a sua conta de administrador, para não trancar a sua
entrada.

- [ ] **Senha errada de outro endereço** (o bloqueio vale para a combinação
  conta + endereço de rede, para ninguém trancar a conta de outra pessoa de
  propósito):
  1. No computador, na tela de entrada do DRW, digite o e-mail do usuário
     de teste e uma senha errada **6 vezes** (o limite é de 5 falhas em
     15 minutos). Na 6ª aparece "Muitas tentativas seguidas. Aguarde
     alguns minutos".
  2. No celular, **desligue o Wi-Fi** (para usar o 4G, outro endereço de
     rede) e abra `https://drw.mna.rgruber.com.br`.
  3. Entre com o mesmo e-mail e a **senha certa**: deve entrar normalmente
     (e pedir o código do autenticador, se o usuário tiver 2FA).
  4. Volte ao computador: o bloqueio continua lá até passar o tempo (cerca
     de 15 minutos) ou até trocar a senha por "Esqueci minha senha".
  5. Na auditoria do DRW, confira o evento de bloqueio ("acesso
     bloqueado").
- [ ] **Tour guiado no celular:**
  1. Como administrador, no computador, abra **Usuários** › o usuário de
     teste › **"Ver o tour de novo"** (ou, no celular, entre com ele e use
     o "?" da barra superior › "Ver o tour guiado").
  2. No celular, entre com o usuário de teste e vá ao **Painel**: o tour
     abre sozinho.
  3. Confira: o balão aparece como **cartão no rodapé** da tela (não em
     cima do conteúdo); nos passos do menu, a **gaveta do menu abre
     sozinha** e mostra o item destacado; "Voltar", "Próximo" e "Pular
     tour" funcionam com o dedo.
  4. Termine o tour: ele não abre mais ao voltar ao Painel.

## 3. Trocar a senha SMTP do SES, as chaves do Inngest e o segredo do editor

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
