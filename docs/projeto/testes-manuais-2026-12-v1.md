# Roteiro de testes manuais (dezembro de 2026, versão 3 de 08/12)

> **Em espera desde 2026-12-08:** prioridade para a produção restrita (v0, ADR-0034).

Antes de começar:

- Serviços: `docker compose up -d`. Aplicação: `pnpm dev` (ou `pnpm dev:reiniciar`).
- Lado vendedor: seu usuário em `bt.localhost:3000`. Lado comprador e usuário comum: `exemplo.localhost:3000` com `demo@exemplo.test` ou outro usuário fictício `@exemplo.test`.
- E-mails chegam no Mailpit (`http://localhost:8025`).
- Nos escritórios que já existem (BT e "exemplo"), marque à mão em **Usuários e acesso → Perfis** as ações novas dos perfis (ex.: "Documentos × enviar para fora" e "Empresas e pessoas × atender titular (LGPD)").
- Marque ☑ o que passou; anote o que falhou, com print.

Saíram desta versão, já aprovados: telas e textos, prévia de e-mail, a maior parte de "Pergunte ao sistema", histórico e auditoria, a lista paginada de clientes da anonimização (25 por página) e os links "API usage" e "API keys" do console.

## 1. Login e segurança da conta

- [ ] **Google e Microsoft** (adiado para o ambiente publicado com HTTPS, v0 ou demonstração, decidido em 2026-12-11: o Google recusa `http://exemplo.localhost`; o endereço de retorno passa a ser o `https://<slug>.<domínio>/api/auth/callback/<provedor>` do ambiente): entrar com as credenciais reais. Antes, uma vez só (gratuito; passo a passo completo em `autenticacao-e-sessao.md`, "Passo a passo: criar os aplicativos"):
  - [ ] **Google** (console.cloud.google.com): projeto; tela de consentimento tipo **Externo**, escopos básicos, publicada ("Em produção"); credencial "ID do cliente OAuth" tipo **Aplicativo da Web** com o endereço de retorno `http://exemplo.localhost:3000/api/auth/callback/google` (e o de cada escritório); copiar para `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`;
  - [ ] **Microsoft** (entra.microsoft.com): "Registros de aplicativo → Novo registro", contas de qualquer diretório e pessoais, plataforma **Web** com `http://exemplo.localhost:3000/api/auth/callback/microsoft`; copiar o ID do aplicativo para `MICROSOFT_CLIENT_ID`, criar um segredo e copiar o **Valor** para `MICROSOFT_CLIENT_SECRET` (anotar o vencimento); `MICROSOFT_TENANT_ID` vazio;
  - [ ] "Confirme que é você" com quem entra só com Google ou Microsoft, sem senha nem 2FA: recebe a orientação de cadastrar passkey ou autenticador;
  - [ ] pôr as variáveis no `.env` (local) ou na Vercel (demonstração) e reiniciar (`pnpm dev:reiniciar`).
- [x] **Senha errada** (testado em 2026-12-11 no tenant exemplo; a parte "de outro endereço" foi para a seção 9, testes no celular): na 6ª tentativa errada em 15 minutos aparece "Muitas tentativas seguidas. Aguarde alguns minutos", mesmo com a senha certa; de outro endereço (ex.: celular no 4G) a conta entra. Junto do aviso aparece "Libera sozinho em até cerca de 15 minutos, sem administrador" com o "?"; "Esqueci minha senha" no mesmo computador ou celular, com a senha nova, entra na hora, sem esperar (antes não pulava a espera). Passkey, Google, Microsoft e o link por e-mail nunca passam por esse bloqueio: com a senha bloqueada, entram normalmente.
- [x] **Tour guiado** (testado em 2026-12-11; balão cortado com fonte maior corrigido; o administrador reabre o tour na ficha do usuário): com um usuário que nunca entrou (ou do outro lado), o tour abre sozinho no painel: 7 passos no lado vendedor (painel, menu, Negócios, Documentos de um negócio, mensagens, busca, conta) e 6 no comprador; Voltar, Próximo e Pular tour; teclado (Enter ou →, ←, Esc); clicar fora não fecha. Concluído ou pulado, não volta a abrir; "Ver o tour de novo" em Minha conta (com a data do último) e o "?" da barra superior recomeçam do passo 1. (No celular: seção 9.) A auditoria mostra concluído, pulado e visto de novo.
- [x] **Senha nova** (testado em 2026-12-11): ao criar senha, medidor com barrinhas e dicas; no "Esqueci minha senha", a mesma senha atual é recusada ("A senha nova precisa ser diferente da atual").
- [x] **Rede do escritório (lista de IPs, ADR-0033)** (testado em 2026-12-11): administrador em **Configurações → Rede do escritório**:
  - [x] a tela mostra "Seu endereço agora" (no computador local, `::1` ou `127.0.0.1`), os perfis marcados e o "?" com as regras; "Incluir meu endereço atual" preenche a linha; endereço inválido (ex.: "escritorio" ou `0.0.0.0/0`) é recusado com a mensagem;
  - [x] em **Usuários e acesso → Perfis → (perfil de um usuário fictício)**, cartão "Rede do escritório" → "Só entra pela rede do escritório" (pede "Confirme que é você");
  - [x] com a lista só com um endereço que não é o seu (ex.: `203.0.113.10`), o usuário fictício desse perfil vê "Acesso só pela rede do escritório" com o endereço dele e o botão "Sair"; a chave de API dele também deixa de funcionar; com o endereço dele na lista, entra normalmente;
  - [x] usuário de outro perfil (não marcado) entra normalmente;
  - [x] marcar um perfil que você mesmo tem, ou salvar uma lista sem o seu endereço tendo perfil marcado, é recusado ("Assim você ficaria de fora");
  - [x] **console** → escritório → "Lista de IPs do escritório" mostra a quantidade e "Limpar a lista de IPs" libera todos;
  - [x] na auditoria: lista alterada (só a quantidade), perfil marcado, bloqueio fora da rede (uma vez por hora, sem o endereço) e lista limpa pela plataforma.
- [x] **Aceite dos termos de uso** (testado em 2026-12-11; a trava vale para toda operação do escritório: telas, API e MCP) (desligado na v0; para testar, `TERMOS_DE_USO=exigir` no `.env` e `pnpm dev:reiniciar`):
  - [x] usuário que ainda não aceitou: depois de entrar (e do 2FA, se exigido) vê "Termos de uso" com o texto inteiro, a versão e o nome do escritório; "Aceitar e continuar" só libera com "Li e aceito" marcado; "Sair" funciona;
  - [x] antes de aceitar, nenhuma tela do escritório abre (qualquer endereço mostra os termos) e o MCP do usuário não responde;
  - [x] aceito, a página pedida abre e os termos não aparecem de novo (nem em outra sessão); em outro escritório da mesma conta, pede de novo;
  - [x] **Usuários e acesso → Usuários**: coluna "Termos" com "Aceito em (data e hora)" (passando o mouse: IP e navegador) ou "Pendente"; sem a variável, "Não exigido";
  - [x] **console** → escritório → "Usuários e aceite dos termos": lista com data e hora, IP e navegador; o "?" explica as regras;
  - [x] **auditoria**: "Termos de uso aceitos" (com versão e código do texto, sem IP).
- [x] **"Confirme que é você"** (testado em 2026-12-11; o caso de quem entra só com Google ou Microsoft foi para o item "Google e Microsoft"):
  - [x] aparece ao excluir, baixar ZIP, ver dados sensíveis, salvar permissões, excluir perfil e atender titular;
  - [x] aceita passkey, código do autenticador ou senha;
  - [x] não pede de novo pelo prazo de **Configurações → Prazos** (1 a 15 minutos; padrão 5), que aparece no diálogo;

## 2. Templates

- [x] **CPF em template (Negócio, Oferta e Contrato; nunca nos materiais):** (testado em 2026-12-12) na revisão, o CPF achado no Word vira a tag da pessoa ou é apagado (nenhum CPF ou RG real fica no template); quem vê dados sensíveis gera com o CPF depois de "Confirme que é você" (evento na auditoria) e o arquivo só é visível para quem gerou, com o selo "Restrito a quem gerou" no data room e nos arquivos do contrato; quem não vê gera sem o CPF e sem confirmação.
- [x] **Endereços:** (testado em 2026-12-12) sócios, signatários e representantes saem com o endereço. Na revisão de um contrato (modo genérico ou registro de base sem endereço no cadastro), as partes vêm como contratante e contratada e o endereço é reconhecido por inteiro: "Km 120", "10º andar", bairro sem a palavra "bairro", "Cidade/UF" e CEP; o de quem é "residente e domiciliado" vai para o representante.
- [x] **Selo "Gerado do template X"** (testado em 2026-12-12) na versão do data room e no arquivo do contrato.
- [x] **Templates nas etapas:** (testado em 2026-12-12) em **Configurações → Cadastros auxiliares → Etapas padrão → Documentos padrão**, escolher o template e salvar; em **Negócio → Etapas**, "Gerar do template" cria o documento no data room.

## 3. Cadastro por documento

- [x] (testado em 2026-12-13) Lê um DOCX e uma imagem ou PDF escaneado (OCR) e propõe os campos para conferência.
- [x] (testado em 2026-12-13) **Escaneado com mais de 8 páginas:** lê só as 8 primeiras e o aviso diz quantas páginas o documento tem e que o limite é 8 (PDF com texto é lido inteiro; o limite vale só para páginas escaneadas, lidas por imagem); o "?" ao lado do aviso (e ao lado do texto de explicação, acima do campo do arquivo) explica o limite de 8 páginas aqui e de 30 no data room, em segundo plano.
- [x] (testado em 2026-12-13) **"Ler com IA":** nomes, cargos e participações melhores que a leitura local; CPF e RG corretos; nada é gravado sem confirmar; o uso conta no consumo e aparece na auditoria sem o texto.
- [x] (testado em 2026-12-13) **Documento de identidade sem CPF ("Ler documento"):** RG (verso), CNH (inclusive o PDF da CNH digital, que só tem texto no rodapé) e passaporte ou visto (linhas "<<<") propõem a pessoa com nome, documento mascarado, nascimento e nacionalidade; o tipo do anexo vem sugerido (RG, CNH ou Outro); gravando, a pessoa nova fica com o documento (tipo, número criptografado, órgão, UF), o nascimento e, no passaporte, "Documento estrangeiro".
- [x] (testado em 2026-12-13) **Ficha com campo "Nome"** (sem CPF): propõe a pessoa com o nome e o que tiver rótulo (nascimento, e-mail, telefone).
- [x] (testado em 2026-12-13) **Foto difícil:** foto de lado é lida mesmo assim; foto com fundo colorido ou scan com as duas faces lado a lado é lida pelo OCR melhorado (pode errar letras; conferir).
- [x] (testado em 2026-12-13) **Pessoa já cadastrada:** aparece com o nome e "já cadastrada", marcada quando é a única; gravando, só os campos **vazios** dela são completados com o que foi lido (nada que já existe é trocado) e o resultado avisa; o documento vai para os anexos dela.
- [x] (testado em 2026-12-13) **Sem nada marcado:** "Cadastrar o que está marcado" avisa em vez de concluir sem fazer nada.
- [x] (testado em 2026-12-13) **"Completar dados com documento"** (botão no topo da pessoa e da empresa): abre a leitura já ligada ao cadastro; a pessoa lida vem ligada a ela (com "Nome no documento" quando o nome difere); gravando, só os campos vazios são completados, o documento vai para os anexos dela e o resultado diz "Pessoa atualizada" (ou "Documento guardado no cadastro") com o botão "Abrir o cadastro".
- [x] (testado em 2026-12-13) **Anexo repetido:** ler e gravar o mesmo arquivo de novo na mesma pessoa não cria um segundo anexo; o resultado avisa "Documento já gravado anteriormente neste cadastro".
- [x] (testado em 2026-12-13) **"Ler a imagem com IA":** em Configurações → APIs e IA, a chave "Leitura de imagem por IA" vem desligada, só liga com o contrato marcado no console e pede confirmação; o botão abre o aviso (imagem inteira, com CPF, RG e foto, para fora do Brasil) e só envia em "Enviar e ler"; aceita imagem ou PDF de até 2 páginas; a pessoa proposta passa pela mesma conferência; o uso aparece no consumo do console e na auditoria, sem conteúdo; desmarcar o contrato no console desliga as duas leituras por IA.

### Consulta de sócios na Receita (novo em 13/12)

- [x] (testado em 2026-12-13) Na empresa com CNPJ, aba "Sócios na Receita": "Consultar sócios na Receita" é um botão; lista os sócios e guarda o PDF "Consulta à Receita (sócios)" nos Anexos da empresa (dados cadastrais, endereço, sócios, fonte e data).
- [x] (testado em 2026-12-13) Consultar de novo no mesmo dia (botão "Consultar de novo" acima da lista): avisa que a consulta de hoje já está nos Anexos, mostra a hora da consulta e não cria um segundo anexo.

## 4. Mensagens e e-mails

- [x] (testado em 2026-12-16) **Mensagem por e-mail:** marcar "Mensagens × enviar por e-mail" num perfil (ex.: Coordenador do negócio; vale para qualquer perfil que tenha a ação); na conversa, "Enviar também por e-mail" manda o aviso com link, sem o texto da mensagem.
- [x] (testado em 2026-12-16) **E-mails do escritório (ADR-0032)**, administrador fictício em **Configurações → E-mails**:
  - [x] (testado em 2026-12-16) **Modelos → Personalizar:** escrever introdução e assinatura no Convite; "Ver prévia" mostra os dois antes de salvar; salvo, aparece o selo "Personalizado" e o convite real (Mailpit) sai com eles; "Voltar ao padrão" apaga;
  - [x] (testado em 2026-12-16) **Envio e remetente:** mostra o serviço e o remetente atual; configurar `nao-responda` + um domínio fictício (ex.: `escritorio-exemplo.com.br`) mostra os registros DNS com "Copiar" e o "?" com o passo a passo; "Verificar agora" (simulado) passa a "verificado" e o próximo e-mail no Mailpit sai com o endereço do domínio; `gmail.com` é recusado; "Remover" volta ao remetente da plataforma.
- [x] (testado em 2026-12-16) **Documento novo disponível:**
  - [x] (testado em 2026-12-16) o vendedor envia um documento liberado a um comprador fictício; depois da aprovação (bloco 6), o comprador recebe o aviso no sino ("documento ... disponível para você"); quem enviou não recebe;
  - [x] (testado em 2026-12-16) incluir outra pessoa do lado vendedor em "Alterar quem vê" avisa só a pessoa incluída (cada pessoa recebe um aviso só por versão: tirar e devolver o acesso não avisa de novo);
  - [x] (testado em 2026-12-16) **decisão da anonimização:** quando quem enviou aprova a anonimização, só as pessoas do lado de quem enviou recebem o aviso (o lado oposto recebe depois, pela liberação ao lado comprador); a janela da revisão explica isso num texto logo abaixo da pergunta (não num "?");
  - [x] (testado em 2026-12-16) sem abrir o sino, em até uns 25 minutos chega um e-mail só, com a quantidade de documentos novos no negócio e sem o nome deles; com o sino aberto antes disso, o e-mail não vai.

## 5. IA

- [x] **OnePager teaser → "Gerar com IA":** pede confirmação, traz a proposta com os nomes reais e nunca oferece o e-book completo. (testado em 2026-12-21)

- [x] **Console → Inteligência artificial:** o link novo "Saldo de créditos no painel do provedor" abre o saldo (`platform.claude.com/spending/billing`) depois de entrar na conta da Anthropic (os de uso e de chaves já foram aprovados). (testado em 2026-12-21)

## 6. Lado comprador (sigilo)

Dois compradores fictícios de compradoras diferentes (A e B) no mesmo negócio do "exemplo":

- [x] (testado em 2026-12-19) A não vê pedidos, documentos, ofertas, mensagens nem tarefas de B.
- [x] (testado em 2026-12-19) O comprador não vê valor estimado, previsão de fechamento, percentual nem objeto; nas etapas, só os nomes.
- [x] (testado em 2026-12-19) No histórico, em "enviado por" e no e-book, o comprador vê "Lado vendedor"; nas menções do canal, só os coordenadores do vendedor.
- [x] (testado em 2026-12-19) E-book: ao liberar, o vendedor escolhe as compradoras ("Todas" como atalho); compradora não liberada não vê a versão.
- [x] (testado em 2026-12-19) Documento "Todos os participantes" enviado por A: só a equipe de A e o vendedor veem.
- [x] (testado em 2026-12-19) "Quem vê" e assinaturas não mostram pessoas de outra compradora.
- [x] (testado em 2026-12-21) **Liberação ao lado comprador (alçada dupla e simples):**
  - [x] (testado em 2026-12-21) em **Usuários e acesso → (usuário) → Liberação ao lado comprador** há duas opções, **alçada dupla** e **alçada simples**, além de retirar a alçada; o "?" explica as regras; marcar pede "Confirme que é você"; quem era aprovador antes ficou com alçada dupla;
  - [x] (testado em 2026-12-21) o vendedor envia um documento liberado a A: o vendedor vê "Aguardando aprovação para o lado comprador"; A não vê; o aprovador recebe o aviso no sino;
  - [x] (testado em 2026-12-21) quem pediu não tem os botões; o aprovador aprova: A passa a ver e recebe o aviso; quem pediu recebe "aprovada";
  - [x] (testado em 2026-12-21) incluir B em "Alterar quem vê" abre novo pedido (B só vê depois de aprovado); tirar A tira o acesso na hora;
  - [x] (testado em 2026-12-21) **Recusar** (botão ao lado de "Aguardando aprovação para o lado comprador", na coluna da versão do data room): só aparece para quem tem alçada; o comprador continua sem ver; a lista "quem vê" não muda; quem pediu recebe "recusada"; o "?" ao lado do botão explica essas regras;
  - [x] (testado em 2026-12-21) imagem ou PDF escaneado: "Aprovar" espera a leitura (OCR) terminar;
  - [x] (testado em 2026-12-21) **alçada dupla** (o antigo "aprovador"): aprova pedidos de outras pessoas, nunca o próprio (o próprio pedido não mostra os botões);
    - [x] (testado em 2026-12-21) **teste completo com duas pessoas com alçada dupla** (Ana e o aprovador, no "exemplo"): pedido, aviso, aprovação e recusa nos documentos, no e-book e no OnePager.
  - [x] (testado em 2026-12-21) **alçada simples:** marcar "alçada simples" em quem envia; o documento que ele libera a A aparece para A na hora, sem pedido pendente; na auditoria, pedido e aprovação pela mesma pessoa; se o arquivo ainda está no OCR, o pedido fica pendente e a própria pessoa clica em "Aprovar" depois;
  - [x] (testado em 2026-12-21) o "?" ao lado de "Quem vê" (envio e "Alterar quem vê") e ao lado de "Aguardando aprovação" mostra as mesmas regras;
  - [x] (testado em 2026-12-21) na auditoria e no histórico do negócio (só o lado vendedor vê): pedido, aprovação, recusa; na auditoria, a marcação de aprovador.
- [x] (testado em 2026-12-21) **E-book e OnePager com alçada** (mesmas regras dos documentos): sem alçada simples, "Liberar ao comprador" abre o pedido; a versão mostra "Aguardando aprovação para o lado comprador (compradoras), pedida por ..." com o "?"; quem tem alçada recebe o aviso no sino e vê Aprovar e Recusar (com o "?" da recusa); a compradora só vê depois de aprovado; recusado, aparece "Liberação recusada" e quem pediu recebe o aviso; com alçada dupla, o próprio pedido precisa de outro aprovador; com alçada simples, libera na hora; tudo na auditoria e no histórico do negócio.
- [x] (testado em 2026-12-21) **Pedido de compradora sem NDA:** no item do pedido, o "?" ao lado de "Documentos no data room" (e ao lado de "Aguardando aprovação do Coordenador") explica as regras: só categorias "Pode ir sem NDA", a compradora só vê depois que o Coordenador (ou administrador) clica em "Aprovar envio", e vale também a alçada da liberação.

## 7. Data room e anonimização

- [x] (testado em 2026-12-19) **OCR:** um PDF escaneado, uma imagem ou um Word só com imagem é encontrado pela busca por uma palavra dele.
- [ ] **OCR em arquivo com texto e imagem:** um Word, PowerPoint ou PDF com texto e uma tabela colada como imagem é encontrado pela busca por uma palavra que só está na imagem (em alguns minutos); o texto lido se soma ao do arquivo e entra também no aviso de clientes: se a imagem cita um cliente de negócio anonimizado, quem enviou recebe o aviso. Word enviado antes de 07/12: rodar `pnpm documentos:indexar` e buscar de novo.
  - [ ] **PDF com texto:** o OCR só roda se alguma imagem ocupar pelo menos 5% de uma página; um PDF só de texto (sem imagem grande) fica disponível e pode ser liberado sem esperar o OCR;
  - [ ] imagens TIFF e GIF dentro do Word e do PowerPoint também são lidas (EMF/WMF, desenhos vetoriais, não: estão na Versão futura).
- [x] (testado em 2026-12-19) **Anonimização em imagens (08/12, opção C):** num negócio com anonimização de clientes, enviar uma foto (PNG/JPEG) ou um PDF escaneado com o nome de um cliente, e um PDF com texto e uma tabela colada como imagem com nome de cliente (o caso real do "ATLAN"):
  - [ ] a versão fica retida ("Revisar anonimização"); ninguém mais vê; a janela de revisão mostra "Lendo as imagens (OCR)…" e os botões ficam travados até terminar;
  - [ ] terminada a leitura (alguns minutos), chega o aviso no sino "As imagens de um documento que você enviou foram lidas…";
  - [ ] a revisão mostra "Nas imagens: N tarjas propostas", os clientes achados (texto + imagens) e os parecidos para marcar; o "?" explica as regras;
  - [ ] **"Ver prévia"** baixa o arquivo com tarja branca e o código (ex.: C00001) no lugar do nome; o resto da imagem continua legível;
  - [ ] **"Trocar pelos códigos"** libera a versão com o selo "Anonimizado"; "Baixar original" continua só para quem pode; a busca por conteúdo não acha o nome do cliente (acha outras palavras da imagem) depois de alguns minutos;
  - [ ] imagem **sem** nome de cliente também fica retida; a revisão diz "Nenhum nome de cliente encontrado nas imagens" e só oferece "Liberar como está";
  - [ ] "Manter o original" libera sem trocar e sem aviso novo;
  - [ ] na auditoria: envio com anonimização, prévia baixada e documento anonimizado (com o número de tarjas, sem nomes);
  - [ ] em negócio **sem** anonimização, a imagem fica disponível direto, como antes.
- [x] (testado em 2026-12-19) **Busca por assunto com o modelo novo (e5-base, 08/12):** depois de `pnpm documentos:indexar` (recalcula os vetores; a tarefa periódica também faz, aos poucos), a busca "Por assunto" com uma pergunta sem as palavras exatas (ex.: "cláusula de não concorrência", "como será o pagamento") traz o documento certo; uma pergunta sem relação (ex.: "receita de bolo") não traz nada.
- [x] (testado em 2026-12-19) **Sigla de 2 letras:** em **Anonimização**, adicionar um cliente "KS" (ou com nome fantasia "KS"); num documento com "KS Fomento" e "ks" minúsculo, o "KS" vira o código direto e o "ks" aparece em **"Nomes parecidos"**, desmarcado (decisão de 2026-12-19); marcado e com "Guardar os marcados como variações", troca nesta vez e, no próximo documento, o "ks" já é trocado sem perguntar.
- [x] (testado em 2026-12-19) **Erro ao adicionar** (ex.: razão social com 1 letra): a mensagem aparece logo acima da linha de inclusão.
- [ ] **Envio para fora** (Negócio → Documentos → caixas das versões → "Enviar para fora"; ou Envios externos → "Novo envio"):
  - [ ] o pedido aguarda a aprovação de um coordenador do vendedor (aviso no sino e e-mail no Mailpit, sem o nome do documento nem o destinatário);
  - [ ] aprovado, o destinatário recebe o link; a página `/e/...` pede o código de 6 dígitos enviado em outro e-mail;
  - [ ] o download aparece na auditoria; revogado ou vencido, o link não abre;
  - [ ] **pedido de documentos:** em "Novo envio", marcar um pedido em "Pedidos de documentos"; aprovado, a página do link mostra a planilha respondida (`...-respondido.xlsx`) com as respostas do momento em que o envio foi montado.

## 8. Segurança (revisão manual)

Com dois usuários fictícios do "exemplo" com perfis diferentes:

- [x] (testado em 2026-12-21) **Isolamento:** trocar o endereço para `bt.localhost:3000` pede login de novo e não mostra dados do outro escritório.
- [x] (testado em 2026-12-21) **IDOR:** link de negócio, documento ou contrato que o outro usuário não vê dá "não encontrado". A tentativa negada vai para a auditoria ("Acesso negado"; contratos e demais itens filtrados corrigidos em c9b1ed2).
- [x] (testado em 2026-12-21) **Permissões:** o perfil restrito não vê nem usa botões sem permissão (criar, editar, excluir, baixar).
- [x] (testado em 2026-12-21) **Data room:** arquivo recém-enviado não baixa antes de ficar "Disponível".
- [x] (testado em 2026-12-21) **Dados pessoais:** CPF, RG e salário mascarados para quem não vê dado sensível, também na API (`/api/docs`, chave do "exemplo").
- [x] (testado em 2026-12-21) **MCP:** sem token, `/api/mcp` recusa; com token, só lê.

## 9. Testes no celular (por último)

Depois da v0 no ar: o celular só alcança o sistema com endereço público (o
`localhost` existe só no computador).

- [x] (testado em 2026-12-22, em produção) **Senha errada de outro endereço:** com a conta bloqueada por senha errada no computador, o celular **no 4G** (fora do Wi-Fi) entra normalmente: o bloqueio vale para a combinação conta + endereço de rede, para ninguém trancar a conta de outra pessoa de propósito.
- [x] (testado em 2026-12-22, em produção) **Tour guiado no celular:** cartão no rodapé e gaveta do menu aberta nos passos do menu.

### Data room e anonimização (aprovado em 2026-12-19, roteiro v3)

- [x] (testado em 2026-12-19) **OCR em arquivo com texto e imagem:** um Word, PowerPoint ou PDF com texto e uma tabela colada como imagem é encontrado pela busca por uma palavra que só está na imagem (em alguns minutos); o texto lido se soma ao do arquivo e entra também no aviso de clientes: se a imagem cita um cliente de negócio anonimizado, quem enviou recebe o aviso. Word enviado antes de 07/12: rodar `pnpm documentos:indexar` e buscar de novo.
  - [x] (testado em 2026-12-19) **PDF com texto:** o OCR só roda se alguma imagem ocupar pelo menos 5% de uma página; um PDF só de texto (sem imagem grande) fica disponível e pode ser liberado sem esperar o OCR;
  - [x] (testado em 2026-12-19) imagens TIFF e GIF dentro do Word e do PowerPoint também são lidas (EMF/WMF, desenhos vetoriais, não: estão na Versão futura).
- [x] (testado em 2026-12-19) **Envio para fora** (Negócio → Documentos → caixas das versões → "Enviar para fora"; ou Envios externos → "Novo envio"):
  - [x] (testado em 2026-12-19) o pedido aguarda a aprovação de um coordenador do vendedor (aviso no sino e e-mail no Mailpit, sem o nome do documento nem o destinatário);
  - [x] (testado em 2026-12-19) aprovado, o destinatário recebe o link; a página `/e/...` pede o código de 6 dígitos enviado em outro e-mail;
  - [x] (testado em 2026-12-19) o download aparece na auditoria; revogado ou vencido, o link não abre;
  - [x] (testado em 2026-12-19) **pedido de documentos:** em "Novo envio", marcar um pedido em "Pedidos de documentos"; aprovado, a página do link mostra a planilha respondida (`...-respondido.xlsx`) com as respostas do momento em que o envio foi montado.

### Produção v0 e login social (aprovado em 2026-12-22, roteiro v3)

- [x] (testado em 2026-12-22) **Documento até "Disponível"** em `https://drw.mna.rgruber.com.br` (antivírus ClamAV e tarefas no Inngest de produção).
- [x] (testado em 2026-12-22) **Arquivo EICAR bloqueado** pelo ClamAV em produção, sem link de download.
- [x] (testado em 2026-12-22) **Login com Google** em produção: convite aceito com "Aceitar com Google" e entrada com "Entrar com Google" (botões empilhados e foto do provedor ignorada corrigidos em 6c242f0).
- [x] (testado em 2026-12-22) **Login com Microsoft** em produção: aplicativo no diretório da RGRUBER (com as declarações de e-mail confirmado); conta Microsoft paga (Microsoft 365) entra de ponta a ponta; conta pessoal com e-mail de outro provedor é recusada com a dica na caixa vermelha (decisão "Microsoft só com e-mail confirmado", 799e554 e 21c6610).
- [x] (testado em 2026-12-22) **"Melhorar resposta com IA"** em produção: no **Painel**, em "Pergunte ao sistema" (não no Ctrl K, que só busca documentos), "Quais são as minhas tarefas?" responde pelo motor local e "Melhorar resposta com IA" reescreve pela IA externa, com o aviso "Resposta gerada por IA" e o contador de usos do dia.
- [x] (testado em 2026-12-22) **Editor de Word** em produção: "Editar no navegador" abre o editor dentro da página do tenant (bloqueio do quadro corrigido em e44ebcc e 1db5df1), salvar cria versão nova no data room e a versão baixada tem a alteração.
- [x] (testado em 2026-12-22) **Limpeza dos dados do teste** em produção: versões excluídas dentro do prazo, negócio de teste excluído e cadastros fictícios apagados; a auditoria mantém os registros.
- [x] (feito em 2026-12-23) **Troca das três chaves expostas em 22/12:** senha SMTP do SES (usuário novo `mna-v0-smtp-2` pelo SES em São Paulo), chave de assinatura (rotação sem fallback, sem uso em produção) e chave de eventos do Inngest, e segredo do editor de Word; depois, Resync no Inngest, documento até disponível, editor de Word abrindo e salvando versão nova.
