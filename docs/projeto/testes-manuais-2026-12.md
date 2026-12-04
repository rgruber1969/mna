# Roteiro de testes manuais (alterações de 30/11 a 04/12/2026)

O que sobrou para depois está em `backlog-futuro.md` (versão cliente e versão futura).

Antes de começar:

- Serviços: `docker compose up -d`.
- Aplicação: `pnpm dev`, ou `pnpm dev:reiniciar` se já estiver rodando.
- Lado vendedor: entre com o seu usuário em `bt.localhost:3000`.
- Lado comprador e usuário comum: use o tenant fictício `exemplo.localhost:3000`, com `demo@exemplo.test`, ou crie um usuário comprador fictício (`@exemplo.test`).
- Marque ☑ o que passou. Anote o que falhou, com print.

## 1. Telas e textos

- [ ] **Painel:** sem prazos próximos, não aparece a frase "Tudo em dia…" nem uma caixa vazia.
- [ ] **Negócio → Empresas e pessoas:** o "?" ao lado de "Encerrar acessos externos" explica o que a ação faz.
- [ ] **Bandeirinhas "Próximas versões":** em Valuation, Assinatura, Anonimização, Templates, Ofertas, Identidade, Usuários e na seção de MCP, mostram só os itens, sem "(versão cliente)" ou "(versão futura)".
- [ ] **Bandeirinha do valuation:** inclui "Tabela de beta e prêmios própria do escritório".
- [ ] **Sobre → Funcionalidades:**
  - [ ] a coluna Situação está real;
  - [ ] a exportação do negócio aparece como "Versão futura";
  - [ ] estão listados o editor de Word, a IA externa e a assinatura.

## 2. Teasers (gaveta do negócio)

- [ ] A gaveta abre larga, sem rolagem horizontal.
- [ ] A pílula da Situação ("Em revisão", "Aprovada") fica numa linha só.
- [ ] A lupa abre o PDF em qualquer versão que você pode baixar, inclusive a Aprovada. Já confirmado em 01/12.

## 3. Valuation

- [ ] **Métodos e ponderação → "Editar os pesos dos métodos":**
  - [ ] a soma aparece ao vivo;
  - [ ] o botão Salvar só funciona com 100%;
  - [ ] depois de salvar, o valuation volta a rascunho.
- [ ] **Sem transações comparáveis:**
  - [ ] aparece "Sem transações comparáveis cadastradas" e "—", nunca "NaN";
  - [ ] o peso é redistribuído entre os outros métodos (coluna "usado: X%"), com aviso.
- [ ] **PDF e Excel do mesmo valuation:** aparece "sem dados (fora do ponderado)", sem NaN.
- [ ] **WACC e ponte:** o "?" no bloco WACC explica beta, prêmios e de onde vêm os números.
- [ ] **Remover valuation:**
  - [ ] pela lixeira na lista e pelo botão "Remover valuation" no detalhe;
  - [ ] a janela de confirmação diz o que será apagado e que não dá para desfazer.
  - Teste num valuation de teste.

## 4. Login Google e Microsoft

- [ ] **Usuários e acesso → aba "Login Google e Microsoft"** (só administrador): mostra só as regras, o que o escritório faz e a situação, sem passo a passo técnico.
- [ ] **Usuário que não é administrador:** não vê a aba.
- [ ] **Console `admin.localhost:3000/login-google-microsoft`:**
  - [ ] mostra a situação, a frequência de cada tarefa e o passo a passo técnico;
  - [ ] lista os endereços de retorno de todos os escritórios.
- [ ] **Convite (escritório "exemplo"):**
  - [ ] o link do convite mostra "Aceitar com Google" e "Aceitar com Microsoft";
  - [ ] sem as credenciais reais, os botões ficam em modo simulado.

## 5. Enviar mensagem por e-mail

- [ ] **Usuários e acesso → Perfis → Perfis de negócio → Coordenador do negócio → Mensagens:** marcar "Enviar por e-mail" e salvar.
- [ ] **Negócio → Atividade → conversa:**
  - [ ] a caixa "Enviar também por e-mail" aparece;
  - [ ] ao enviar, o aviso com o link chega no Mailpit (`http://localhost:8025`), sem o texto da mensagem.

## 6. Pergunte ao sistema (IA sob demanda)

- [ ] **Sem chave configurada:** a pergunta responde sem IA e não aparece o botão "Melhorar resposta com IA".
- [ ] **Com chave no `.env` e a IA ligada em Configurações → IA:**
  - [ ] o botão aparece com "restam N usos da IA hoje";
  - [ ] ao clicar, a resposta da IA substitui a local.
- [ ] **Ícone de consumo:**
  - [ ] o administrador vê tokens e custo do dia e do mês;
  - [ ] o usuário comum vê só os usos restantes.
- [ ] **OnePager teaser → "Gerar com IA"** (só com chave):
  - [ ] pede confirmação;
  - [ ] traz a proposta com os nomes reais de volta;
  - [ ] o e-book completo nunca aparece como opção.

## 7. Lado comprador (sigilo)

Use dois compradores fictícios de compradoras diferentes (A e B) no mesmo negócio do escritório "exemplo".

- [ ] **Entre compradoras:** A não vê pedidos, documentos, ofertas, mensagens nem tarefas de B.
- [ ] **Dados do negócio:** o comprador não vê valor estimado, previsão de fechamento, percentual nem objeto.
- [ ] **Etapas:** o comprador vê só o nome das etapas, sem observações nem responsáveis.
- [ ] **Nomes do vendedor:**
  - [ ] no histórico, em "enviado por" e no e-book, o comprador vê "Lado vendedor" no lugar do nome;
  - [ ] nas menções do canal, só os coordenadores do vendedor aparecem.
- [ ] **E-book:**
  - [ ] ao liberar, o vendedor escolhe as compradoras (com o atalho "Todas");
  - [ ] uma compradora não liberada não vê a versão.
- [ ] **Documento "Todos os participantes" enviado por A:** só a equipe de A e o vendedor veem.
- [ ] **Lista "quem vê" e assinaturas:** não aparecem pessoas de outra compradora.

## 8. Segurança (o que dá para sentir na tela)

- [ ] **Login:** errar a senha muitas vezes seguidas gera a mensagem "Muitas tentativas seguidas…". Teste com usuário fictício.
- [ ] **Ofertas e contratos:** o envio de arquivos continua funcionando no data room, nos anexos de mensagens, nas ofertas e nos contratos.
- [ ] **Editor de Word e prévias de PDF** (OnlyOffice ligado): continuam abrindo, sem erro no console do navegador (F12). As novas regras de segurança da página podem bloquear algo.
- [ ] **Templates:** enviar um DOCX normal continua funcionando.

## 9. Novidades de 02/12 (lista retomada)

Antes: nos escritórios que já existem (BT e "exemplo"), marque à mão em **Usuários e acesso → Perfis** as ações novas "Documentos × enviar para fora" e "Empresas e pessoas × atender titular (LGPD)". Elas não entram sozinhas nos perfis antigos.

- [ ] **Auditoria legível:**
  - [ ] os eventos mostram o nome atual do negócio, empresa, pessoa, documento, oferta, contrato, valuation ou perfil;
  - [ ] um registro apagado aparece como "registro excluído", e um que você não pode ver, como "registro sem acesso";
  - [ ] o identificador continua no tooltip.
- [ ] **Selo "Gerado do template X":** gere um documento de template no data room e no contrato; o selo aparece na versão e no arquivo do contrato.
- [ ] **Cadastro por documento:**
  - [ ] lê um DOCX (ex.: contrato social em Word) e propõe os campos para conferência;
  - [ ] lê uma imagem ou PDF escaneado (por OCR; pode levar alguns segundos).
- [ ] **OCR no data room:**
  - [ ] envie um PDF escaneado; depois de alguns instantes, a busca por uma palavra dele encontra o documento;
  - [ ] num escaneado que cita um cliente, quem enviou recebe o aviso da anonimização (só aviso; a imagem não é coberta).
- [ ] **Apurações mensais** (contrato com honorário variável → aba "Apurações"):
  - [ ] lançar horas ou a base do mês mostra o valor calculado;
  - [ ] o limite mensal é respeitado;
  - [ ] o financeiro recebe o aviso.
- [ ] **CPF nos templates de contrato:**
  - [ ] a tag de CPF só aparece em template de contrato;
  - [ ] quem vê dados sensíveis gera com o CPF preenchido, e o evento fica na auditoria;
  - [ ] o arquivo gerado com CPF só é visível para quem gerou;
  - [ ] quem não vê dados sensíveis gera sem o CPF.
- [ ] **Envio para fora do sistema** (documento do data room, e-book ou OnePager):
  - [ ] o pedido de envio fica aguardando a aprovação de um coordenador do vendedor (aviso no sino);
  - [ ] depois de aprovado, o destinatário recebe o link no Mailpit; a página `/e/...` pede o código de 6 dígitos, que chega em outro e-mail;
  - [ ] o download fica registrado e aparece na auditoria;
  - [ ] depois de revogar, ou passado o prazo, o link não abre mais.
- [ ] **Anonimização a pedido do titular (LGPD)** (Pessoas, e Configurações → aba do titular), numa pessoa fictícia:
  - [ ] o pedido é registrado com o prazo de 15 dias;
  - [ ] para atender, é preciso digitar o nome do titular; depois disso, os dados aparecem anonimizados;
  - [ ] os vínculos com contratos assinados continuam, marcados como exceção.
- [ ] **"Confirme que é você":**
  - [ ] aparece ao excluir, baixar ZIP, ver dados sensíveis, salvar permissões ou excluir perfil e atender titular;
  - [ ] aceita passkey, código do autenticador ou senha;
  - [ ] não pede de novo por 5 minutos;
  - [ ] quem entra só com Google ou Microsoft, sem senha nem 2FA, recebe a orientação de cadastrar uma passkey ou um autenticador.
- [ ] **Templates nas etapas:**
  - [ ] em Configurações, ligue um template a um documento padrão de etapa;
  - [ ] na etapa do negócio, "Gerar" cria o documento no data room.
- [ ] **Endereços nas tags:** sócios, signatários e representantes saem com o endereço no documento gerado.
- [ ] **Pergunte ao sistema:** a resposta local vem primeiro, e a IA só é usada ao clicar "Melhorar resposta com IA" (ver bloco 6).

## 10. Novidades de 03 e 04/12 (IA e busca por assunto)

Use só o escritório fictício "exemplo" e documentos fictícios. Cada uso da IA gasta centavos da chave.

- [ ] **Console `admin.localhost:3000` → Inteligência artificial:**
  - [ ] "Padrão de todos os escritórios": trocar o modelo e o limite diário e salvar; a mudança aparece na auditoria;
  - [ ] "Por escritório": uma exceção de limite para o "exemplo" (ex.: 2) vale no lugar do padrão; "Usar o padrão" volta ao padrão;
  - [ ] **Consumo:** a tabela mostra usos hoje, usos no mês, tokens e custo do mês por escritório e aumenta depois de um uso da IA;
  - [ ] os links "Uso e custo no painel do provedor" e "Chaves de API no painel do provedor" abrem a página certa da Anthropic. O de uso ainda não foi conferido.
- [ ] **Limite diário:** com o limite do "exemplo" em 2, o terceiro uso no dia mostra o aviso de limite atingido, e a resposta local continua.
- [ ] **Leitura por IA no cadastro, as duas chaves:**
  - [ ] com o contrato desligado no console, Configurações → IA do "exemplo" mostra a leitura "Bloqueada" e não deixa ligar;
  - [ ] marque no console "Contrato de tratamento de dados com o provedor assinado" para o "exemplo"; o administrador do escritório consegue ligar, com a confirmação que explica o que é enviado;
  - [ ] o "?" explica o que vai (texto com CPF, RG etc. tapados; nomes, cargos e participações vão) e a alternativa de esperar o contrato;
  - [ ] desligar o contrato no console desliga a leitura no escritório.
- [ ] **Cadastro por documento → "Ler com IA"** (contrato social fictício):
  - [ ] a proposta traz nomes, cargos e participações melhores que a leitura local;
  - [ ] CPF e RG voltam corretos, com os valores do documento;
  - [ ] nada é gravado sem confirmar;
  - [ ] o uso conta no consumo e aparece na auditoria sem o texto do documento.
- [ ] **Busca por assunto** (Busca, ou Ctrl K → documentos):
  - [ ] "Como buscar" oferece "Por palavra", "Por assunto" e os dois juntos;
  - [ ] uma frase como "não concorrência" acha um documento que diz "não atuar no mesmo ramo", mostrando o trecho;
  - [ ] um documento que você não pode ver nunca aparece;
  - [ ] um documento recém-enviado entra na busca por assunto em até uns 20 minutos.

## 11. Segurança: revisão manual (no lugar do Strix)

Em 04/12 o Strix foi barrado pelos filtros da Anthropic (relatório em `docs/seguranca/strix-2026-12-04.md`). Conferir à mão, com dois usuários fictícios do "exemplo" com perfis diferentes:

- [ ] **Isolamento:** com a sessão do "exemplo", trocar o endereço para `bt.localhost:3000` pede login de novo, e nenhum dado do outro escritório aparece.
- [ ] **IDOR:** colar na barra de endereço o link de um negócio, documento ou contrato que o outro usuário não vê dá "não encontrado".
- [ ] **Permissões:** o perfil mais restrito não vê nem consegue usar botões de ações sem permissão (criar, editar, excluir, baixar).
- [ ] **Data room:** um arquivo recém-enviado não baixa antes de ficar "Disponível".
- [ ] **Dados pessoais:** CPF, RG e salário aparecem mascarados para quem não vê dado sensível, também na API (`/api/docs`, com chave do "exemplo").
- [ ] **MCP:** sem token, `/api/mcp` recusa; com token, só lê.
