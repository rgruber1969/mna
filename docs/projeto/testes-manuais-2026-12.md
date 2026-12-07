# Roteiro de testes manuais (alterações de 30/11 a 04/12/2026; revisto em 07/12)

O que sobrou para depois está em `backlog-futuro.md` (versão cliente e versão futura).

Antes de começar:

- Serviços: `docker compose up -d`.
- Aplicação: `pnpm dev`, ou `pnpm dev:reiniciar` se já estiver rodando.
- Lado vendedor: entre com o seu usuário em `bt.localhost:3000`.
- Lado comprador e usuário comum: use o tenant fictício `exemplo.localhost:3000`, com `demo@exemplo.test`, ou crie um usuário comprador fictício (`@exemplo.test`).
- Marque ☑ o que passou. Anote o que falhou, com print.

## 1. Telas e textos

- [ ] **Negócio → Dados gerais** (bloco da situação, abaixo de Suspender/Concluir/Encerrar; só para quem é **administrador do escritório**): o "?" ao lado de "Encerrar acessos externos" explica o que a ação faz.
- [ ] **Sobre → Funcionalidades:**
  - [ ] a coluna Situação está real;
  - [ ] a exportação do negócio aparece como "Versão futura";
  - [ ] estão listados o editor de Word, a IA externa e a assinatura.

## 2. E-book e OnePager

- [ ] Testes adicionais (a definir).

## 3. Valuation

- [ ] Testes adicionais (a definir).

## 4. Login Google e Microsoft

- [ ] Teste com as credenciais reais, depois de criar os aplicativos no Google Cloud e no Microsoft Entra.

## 5. Templates

- [ ] **CPF nos templates de contrato:**
  - [ ] a tag de CPF só aparece em template de contrato;
  - [ ] quem vê dados sensíveis gera com o CPF preenchido, e o evento fica na auditoria;
  - [ ] o arquivo gerado com CPF só é visível para quem gerou;
  - [ ] quem não vê dados sensíveis gera sem o CPF.
- [ ] **Endereços nas tags:** sócios, signatários e representantes saem com o endereço no documento gerado.

## 6. Cadastro por documento

- [ ] **Cadastro por documento:**
  - [ ] lê um DOCX (ex.: contrato social em Word) e propõe os campos para conferência;
  - [ ] lê uma imagem ou PDF escaneado (por OCR; pode levar alguns segundos).
- [ ] **Cadastro por documento → "Ler com IA"** (contrato social fictício):
  - [ ] a proposta traz nomes, cargos e participações melhores que a leitura local;
  - [ ] CPF e RG voltam corretos, com os valores do documento;
  - [ ] nada é gravado sem confirmar;
  - [ ] o uso conta no consumo e aparece na auditoria sem o texto do documento.

## 7. Enviar mensagem por e-mail

- [ ] **Usuários e acesso → Perfis → Perfis de negócio → Coordenador do negócio → Mensagens:** marcar "Enviar por e-mail" e salvar.
- [ ] **Negócio → Atividade → conversa:**
  - [ ] a caixa "Enviar também por e-mail" aparece;
  - [ ] ao enviar, o aviso com o link chega no Mailpit (`http://localhost:8025`), sem o texto da mensagem.

## 8. Pergunte ao sistema (IA sob demanda)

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

## 9. Lado comprador (sigilo)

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

## 10. Novidades de 02/12 (lista retomada)

Antes: nos escritórios que já existem (BT e "exemplo"), marque à mão em **Usuários e acesso → Perfis** as ações novas "Documentos × enviar para fora" e "Empresas e pessoas × atender titular (LGPD)". Elas não entram sozinhas nos perfis antigos.

- [ ] **Histórico do negócio com detalhes** (Negócio → Histórico e gaveta do kanban):
  - [ ] as ações mostram o nome do documento, oferta, template ou material (ex.: "Documento "Contrato" baixado", "E-book teaser: versão 2 criada");
  - [ ] uma segunda linha traz os demais detalhes (versão, formato, canal, campos alterados);
  - [ ] ao editar os dados do negócio, o evento diz quais campos mudaram (sem os valores);
  - [ ] um documento que você não pode ver aparece como "registro sem acesso".
- [ ] **Auditoria legível:**
  - [ ] os eventos mostram o nome atual do negócio, empresa, pessoa, documento, oferta, contrato, valuation ou perfil;
  - [ ] um registro apagado aparece como "registro excluído", e um que você não pode ver, como "registro sem acesso";
  - [ ] o identificador continua no tooltip.
- [ ] **Selo "Gerado do template X":** gere um documento de template no data room e no contrato; o selo aparece na versão e no arquivo do contrato.
- [ ] **OCR no data room:**
  - [ ] envie um PDF escaneado, uma imagem ou um Word que só tem uma imagem colada (ex.: recibo); depois de alguns instantes, a busca por uma palavra dele encontra o documento;
  - [ ] num escaneado que cita um cliente, quem enviou recebe o aviso da anonimização (só aviso; a imagem não é coberta).
- [ ] **Envio para fora do sistema** (documento do data room, e-book ou OnePager):
  - Onde fica (só lado vendedor, negócio aberto, perfil do negócio com "Documentos × Enviar para fora"; o "Coordenador do negócio" já vem com ela):
    - data room: **Negócio → Documentos**, marque as caixas das versões → botão "Enviar para fora (n)";
    - e-book e OnePager: **Negócio → Compradoras e ofertas** → atalho "Teasers (n)" ou "Completos (n)" no cartão → na versão, menu "⋯" → "Enviar para fora";
    - ou direto em **Negócio → Envios externos** → "Enviar para fora" → "Novo envio".
  - [ ] o pedido de envio fica aguardando a aprovação de um coordenador do vendedor (aviso no sino);
  - [ ] depois de aprovado, o destinatário recebe o link no Mailpit; a página `/e/...` pede o código de 6 dígitos, que chega em outro e-mail;
  - [ ] o download fica registrado e aparece na auditoria;
  - [ ] depois de revogar, ou passado o prazo, o link não abre mais.
- [ ] **"Confirme que é você":**
  - [ ] aparece ao excluir, baixar ZIP, ver dados sensíveis, salvar permissões ou excluir perfil e atender titular;
  - [ ] aceita passkey, código do autenticador ou senha;
  - [ ] não pede de novo pelo prazo escolhido em **Configurações → Prazos** ("Confirme que é você": de 1 a 15 minutos; padrão 5); o diálogo mostra esse prazo;
  - [ ] quem entra só com Google ou Microsoft, sem senha nem 2FA, recebe a orientação de cadastrar uma passkey ou um autenticador.
- [ ] **Prévia de e-mail** (nada é enviado ao abrir a prévia; conferir o Mailpit vazio depois):
  - [ ] com um administrador fictício, **Configurações → E-mails** lista todos os e-mails do sistema (quem recebe, quando, se é enviado por uma pessoa ou pelo sistema); "Ver prévia" mostra De, Para, Assunto, a mensagem como chega (com o logo) e o texto puro;
  - [ ] **Convidar usuário:** "Ver prévia do e-mail" com nome e e-mail digitados;
  - [ ] **Envio para fora** (Negócio → Envios externos → novo envio): a prévia mostra o nome, a mensagem e o prazo digitados;
  - [ ] **Mensagens:** marcando "Também enviar por e-mail" aparece a prévia (precisa da permissão "Mensagens × enviar por e-mail");
  - [ ] **Contrato:** "Prévia do e-mail ao financeiro" ao lado de "Enviar ao financeiro"; na apuração, a prévia usa a competência e o valor digitados; sem e-mail do financeiro na contratada, o "Para" explica que ninguém recebe e quem é avisado no sistema.
- [ ] **Templates nas etapas:**
  - [ ] em **Configurações → Cadastros auxiliares → Etapas padrão**, na seção "Documentos padrão" (abaixo da tabela de etapas), escolha o template na coluna "Template" e salve;
  - [ ] em **Negócio → Etapas**, na etapa, "Documentos padrão" → "Gerar do template" cria o documento no data room (só em etapas criadas a partir de uma etapa padrão).
- [ ] **Pergunte ao sistema:** a resposta local vem primeiro, e a IA só é usada ao clicar "Melhorar resposta com IA" (ver bloco 8).

## 11. Novidades de 03 e 04/12 (IA e busca por assunto)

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
- [ ] **Busca por assunto** (Busca, ou Ctrl K → documentos):
  - [ ] "Como buscar" oferece "Por palavra", "Por assunto" e os dois juntos;
  - [ ] uma frase como "não concorrência" acha um documento que diz "não atuar no mesmo ramo", mostrando o trecho;
  - [ ] um documento que você não pode ver nunca aparece;
  - [ ] um documento recém-enviado entra na busca por assunto em até uns 20 minutos.

## 12. Segurança: revisão manual (no lugar do Strix)

Em 04/12 o Strix foi barrado pelos filtros da Anthropic (relatório em `docs/seguranca/strix-2026-12-04.md`). Conferir à mão, com dois usuários fictícios do "exemplo" com perfis diferentes:

- [ ] **Isolamento:** com a sessão do "exemplo", trocar o endereço para `bt.localhost:3000` pede login de novo, e nenhum dado do outro escritório aparece.
- [ ] **IDOR:** colar na barra de endereço o link de um negócio, documento ou contrato que o outro usuário não vê dá "não encontrado".
- [ ] **Permissões:** o perfil mais restrito não vê nem consegue usar botões de ações sem permissão (criar, editar, excluir, baixar).
- [ ] **Data room:** um arquivo recém-enviado não baixa antes de ficar "Disponível".
- [ ] **Dados pessoais:** CPF, RG e salário aparecem mascarados para quem não vê dado sensível, também na API (`/api/docs`, com chave do "exemplo").
- [ ] **MCP:** sem token, `/api/mcp` recusa; com token, só lê.
