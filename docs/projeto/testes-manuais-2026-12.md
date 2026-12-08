# Roteiro de testes manuais (dezembro de 2026, versão de 07/12)

Antes de começar:

- Serviços: `docker compose up -d`. Aplicação: `pnpm dev` (ou `pnpm dev:reiniciar`).
- Lado vendedor: seu usuário em `bt.localhost:3000`. Lado comprador e usuário comum: `exemplo.localhost:3000` com `demo@exemplo.test` ou outro usuário fictício `@exemplo.test`.
- E-mails chegam no Mailpit (`http://localhost:8025`).
- Nos escritórios que já existem (BT e "exemplo"), marque à mão em **Usuários e acesso → Perfis** as ações "Documentos × enviar para fora" e "Empresas e pessoas × atender titular (LGPD)".
- Marque ☑ o que passou; anote o que falhou, com print.

## 1. Telas e textos

- [ ] **Negócio → Dados gerais** (administrador do escritório): o "?" de "Encerrar acessos externos" explica a ação.
- [ ] **Sobre → Funcionalidades:** situação real; exportação do negócio como "Versão futura"; editor de Word, IA externa e assinatura listados.

## 2. Login e segurança da conta

- [ ] **Google e Microsoft:** entrar com as credenciais reais (depois de criar os aplicativos no Google Cloud e no Microsoft Entra).
- [ ] **Senha errada:** na 6ª tentativa errada em 15 minutos aparece "Muitas tentativas seguidas. Aguarde alguns minutos", mesmo com a senha certa; de outro endereço (ex.: celular no 4G) a conta entra.
- [ ] **"Confirme que é você":**
  - [ ] aparece ao excluir, baixar ZIP, ver dados sensíveis, salvar permissões, excluir perfil e atender titular;
  - [ ] aceita passkey, código do autenticador ou senha;
  - [ ] não pede de novo pelo prazo de **Configurações → Prazos** (1 a 15 minutos; padrão 5), que aparece no diálogo;
  - [ ] quem entra só com Google ou Microsoft, sem senha nem 2FA, recebe a orientação de cadastrar passkey ou autenticador.

## 3. Templates

- [ ] **CPF em template de contrato:** a tag de CPF só aparece em template de contrato; quem vê dados sensíveis gera com o CPF (evento na auditoria) e o arquivo só é visível para quem gerou; quem não vê gera sem o CPF.
- [ ] **Endereços:** sócios, signatários e representantes saem com o endereço.
- [ ] **Selo "Gerado do template X"** na versão do data room e no arquivo do contrato.
- [ ] **Templates nas etapas:** em **Configurações → Cadastros auxiliares → Etapas padrão → Documentos padrão**, escolher o template e salvar; em **Negócio → Etapas**, "Gerar do template" cria o documento no data room.

## 4. Cadastro por documento

- [ ] Lê um DOCX e uma imagem ou PDF escaneado (OCR) e propõe os campos para conferência.
- [ ] **"Ler com IA":** nomes, cargos e participações melhores que a leitura local; CPF e RG corretos; nada é gravado sem confirmar; o uso conta no consumo e aparece na auditoria sem o texto.

## 5. Mensagens e e-mails

- [ ] **Mensagem por e-mail:** marcar "Mensagens × enviar por e-mail" no perfil Coordenador do negócio; na conversa, "Enviar também por e-mail" manda o aviso com link, sem o texto da mensagem.
- [ ] **Prévia de e-mail** (nada é enviado; o Mailpit continua vazio):
  - [ ] administrador fictício: **Configurações → E-mails** lista todos os e-mails (quem recebe, quando, pessoa ou sistema); "Ver prévia" mostra De, Para, Assunto, a mensagem com o logo e o texto puro;
  - [ ] **Personalizar** (Configurações → E-mails → Modelos): escrever introdução e assinatura no Convite, "Ver prévia" mostra os dois antes de salvar; salvo, aparece o selo "Personalizado" e o convite real (Mailpit) sai com eles; "Voltar ao padrão" apaga;
  - [ ] **Envio e remetente:** mostra o serviço e o remetente atual; configurar `nao-responda` + um domínio fictício (ex.: `escritorio-exemplo.com.br`) mostra os registros DNS com "Copiar" e o "?" com o passo a passo; "Verificar agora" (simulado) passa a "verificado" e o próximo e-mail no Mailpit sai com o endereço do domínio; `gmail.com` é recusado; "Remover" volta ao remetente da plataforma;
  - [ ] "Ver prévia do e-mail" em convidar usuário, novo envio para fora, mensagem com "Também enviar por e-mail", "Enviar ao financeiro" do contrato e apuração, com os dados digitados.
- [ ] **Documento novo disponível:**
  - [ ] o vendedor envia um documento liberado a um comprador fictício; depois da aprovação (bloco 7), o comprador recebe o aviso no sino ("documento ... disponível para você"); quem enviou não recebe;
  - [ ] incluir outra pessoa do lado vendedor em "Alterar quem vê" avisa só a pessoa incluída;
  - [ ] na decisão da anonimização, só o lado de quem enviou recebe o aviso;
  - [ ] sem abrir o sino, em até uns 25 minutos chega um e-mail só, com a quantidade de documentos novos no negócio e sem o nome deles; com o sino aberto antes disso, o e-mail não vai.

## 6. Pergunte ao sistema e IA

- [ ] **Sem chave:** responde sem IA, sem o botão "Melhorar resposta com IA".
- [ ] **Com chave e IA ligada (Configurações → IA):** o botão mostra "restam N usos da IA hoje" e a resposta da IA substitui a local.
- [ ] **Ícone de consumo:** administrador vê tokens e custo do dia e do mês; usuário comum vê só os usos restantes.
- [ ] **OnePager teaser → "Gerar com IA":** pede confirmação, traz a proposta com os nomes reais e nunca oferece o e-book completo.
- [ ] **Console → Inteligência artificial:** padrão de modelo e limite (auditado); exceção de limite para o "exemplo" e "Usar o padrão"; tabela de consumo atualizada depois de um uso; links do painel do provedor.
- [ ] **Limite diário:** com limite 2 no "exemplo", o terceiro uso avisa o limite e a resposta local continua.
- [ ] **Leitura por IA no cadastro:** com o contrato desligado no console, Configurações → IA mostra "Bloqueada"; marcado o contrato, o administrador do escritório liga com confirmação; o "?" explica o que vai; desligar no console desliga no escritório.
- [ ] **Busca por assunto:** "Como buscar" oferece palavra, assunto e os dois; "não concorrência" acha "não atuar no mesmo ramo" com o trecho; documento sem acesso nunca aparece; documento novo entra em até uns 20 minutos.

## 7. Lado comprador (sigilo)

Dois compradores fictícios de compradoras diferentes (A e B) no mesmo negócio do "exemplo":

- [ ] A não vê pedidos, documentos, ofertas, mensagens nem tarefas de B.
- [ ] O comprador não vê valor estimado, previsão de fechamento, percentual nem objeto; nas etapas, só os nomes.
- [ ] No histórico, em "enviado por" e no e-book, o comprador vê "Lado vendedor"; nas menções do canal, só os coordenadores do vendedor.
- [ ] E-book: ao liberar, o vendedor escolhe as compradoras ("Todas" como atalho); compradora não liberada não vê a versão.
- [ ] Documento "Todos os participantes" enviado por A: só a equipe de A e o vendedor veem.
- [ ] "Quem vê" e assinaturas não mostram pessoas de outra compradora.
- [ ] **Dupla checagem da liberação ao lado comprador:**
  - [ ] em **Usuários e acesso → (usuário) → Liberação ao lado comprador**, marcar um aprovador (pede "Confirme que é você");
  - [ ] o vendedor envia um documento liberado a A: o vendedor vê "Aguardando aprovação para o lado comprador"; A não vê; o aprovador recebe o aviso no sino;
  - [ ] quem pediu não tem os botões; o aprovador aprova: A passa a ver e recebe o aviso; quem pediu recebe "aprovada";
  - [ ] incluir B em "Alterar quem vê" abre novo pedido (B só vê depois de aprovado); tirar A tira o acesso na hora;
  - [ ] recusar: o comprador continua sem ver; quem pediu recebe "recusada";
  - [ ] imagem ou PDF escaneado: "Aprovar" espera a leitura (OCR) terminar;
  - [ ] na auditoria: pedido, aprovação, recusa e a marcação de aprovador.

## 8. Data room e anonimização

- [ ] **OCR:** um PDF escaneado, uma imagem ou um Word só com imagem é encontrado pela busca por uma palavra dele.
- [ ] **Escaneado que cita cliente** de negócio anonimizado: quem enviou recebe o aviso no sino.
- [ ] **Sigla de 2 letras:** em **Anonimização**, adicionar um cliente "KS" (ou com nome fantasia "KS"); num documento com "KS Fomento" e "ks" minúsculo, só o "KS" em maiúsculas vira o código.
- [ ] **Erro ao adicionar** (ex.: razão social com 1 letra): a mensagem aparece logo acima da linha de inclusão.
- [ ] **Envio para fora** (Negócio → Documentos → caixas das versões → "Enviar para fora"; ou Envios externos → "Novo envio"):
  - [ ] o pedido aguarda a aprovação de um coordenador do vendedor (aviso no sino);
  - [ ] aprovado, o destinatário recebe o link; a página `/e/...` pede o código de 6 dígitos enviado em outro e-mail;
  - [ ] o download aparece na auditoria; revogado ou vencido, o link não abre.

## 9. Histórico e auditoria

- [ ] **Histórico do negócio:** ações com o nome do documento, oferta, template ou material; segunda linha com versão, formato, canal ou campos alterados (sem valores); documento sem acesso aparece como "registro sem acesso".
- [ ] **Auditoria:** nomes atuais de negócio, empresa, pessoa, documento, oferta, contrato, valuation ou perfil; "registro excluído" e "registro sem acesso"; identificador no tooltip.

## 10. Segurança (revisão manual)

Com dois usuários fictícios do "exemplo" com perfis diferentes:

- [ ] **Isolamento:** trocar o endereço para `bt.localhost:3000` pede login de novo e não mostra dados do outro escritório.
- [ ] **IDOR:** link de negócio, documento ou contrato que o outro usuário não vê dá "não encontrado".
- [ ] **Permissões:** o perfil restrito não vê nem usa botões sem permissão (criar, editar, excluir, baixar).
- [ ] **Data room:** arquivo recém-enviado não baixa antes de ficar "Disponível".
- [ ] **Dados pessoais:** CPF, RG e salário mascarados para quem não vê dado sensível, também na API (`/api/docs`, chave do "exemplo").
- [ ] **MCP:** sem token, `/api/mcp` recusa; com token, só lê.
