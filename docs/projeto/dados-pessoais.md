# MNA: dados pessoais e auditoria

Aplicação das regras do ADR-0007 (proteção de dados pessoais) ao MNA.
Este arquivo é o **inventário de dados pessoais** do projeto: todo campo
novo com dado pessoal é registrado aqui no mesmo commit.

## Classificação

* **Pessoal:** legível no banco, acesso controlado por permissão.
* **Sensível:** criptografado por campo no banco; exibido legível na
  aplicação para quem tem permissão; **cada visualização é auditada**.

## Inventário

| Titulares | Dado | Classificação | Base legal | Observação |
|---|---|---|---|---|
| Usuários | Nome, e-mail, telefone | Pessoal | Contrato | E-mail usado no login e nos convites |
| Usuários | CPF | **Sensível** | Contrato | |
| Usuários | Aceite dos termos de uso: nome e e-mail no momento do aceite, endereço IP, navegador (user agent, até 500 caracteres), idioma, endereço do tenant, sessão, data e hora, versão e hash do texto | Pessoal | Legítimo interesse (prova do aceite) e obrigação de demonstrar conformidade (LGPD, art. 6º, X) | Tabela `aceite_de_termos` (2026-12-08), imutável (a aplicação só insere e lê); vista pelos administradores do tenant (lista de usuários) e pelo console (usuários do tenant, consulta auditada); a auditoria guarda só versão e hash, sem IP nem navegador; apagada com a conta ou o tenant |
| Usuários | Endereço IP e navegador da sessão | Pessoal | Legítimo interesse (segurança) | Tabela `sessao`; apagados quando a sessão termina |
| Quem tenta entrar ou usa a API | Hash (SHA-256) do e-mail, do IP e da credencial, com contagem por janela | Pessoal (pseudonimizado) | Legítimo interesse (segurança: limite de tentativas) | Tabela `limite_de_uso` (2026-12-01); nunca o e-mail, o IP ou a chave em claro; janelas com mais de 2 dias são apagadas aos poucos pela própria aplicação |
| Usuários | Passkeys: chave pública e nome dado ao aparelho | Pessoal | Contrato | Tabela `chave_de_acesso`; a chave privada nunca sai do aparelho |
| Usuários | Foto (opcional, enviada pela própria pessoa) | Pessoal | Consentimento (a pessoa envia e remove quando quiser) | Da conta, vale em todos os tenants; guardada no armazenamento de arquivos, reduzida a 256 × 256 px, sem metadados (EXIF); apagada ao ser trocada ou removida |
| Convidados | Nome e e-mail do convite | Pessoal | Contrato | Tabelas `convite` e `convite_plataforma`; token guardado só como hash |
| Pessoas do tenant (sócios, partes, representantes, contatos) | Nome, e-mail, telefone, nacionalidade, estado civil, profissão, data de nascimento, endereço completo | Pessoal | Contrato | Qualificação nos contratos (dominio.md, "Pessoa e usuário") |
| Pessoas do tenant | CPF, documento de identidade (RG ou CNH, com órgão emissor e UF; tipo desde 2026-12-12) ou documento estrangeiro | **Sensível** | Contrato | Criptografados com a chave do tenant; CPF com índice cego para evitar duplicidade |
| Pessoas e empresas do tenant | Anexos do cadastro (ex.: RG, CPF, comprovante de CNPJ, contrato social) | **Sensível** | Contrato | Criptografados com a chave do tenant antes de ir para o armazenamento; download só pelo servidor, com permissão e auditoria; o documento lido no cadastro a partir de documento pode ficar como anexo (ADR-0021) |
| Pessoas e empresas do tenant | Dados bancários: agência, conta e chave Pix (2026-11-19) | **Sensível** | Contrato | Criptografados por campo com a chave do tenant (também nas empresas, por simplicidade); mascarados nas telas; "Mostrar" revela com auditoria (na pessoa, exige permissão de editar) |
| Participantes dos negócios | Texto das notas internas (livre; pode conter dados pessoais digitados) | Pessoal | Contrato | Tabela `nota_interna`; visível só ao lado de quem criou (ou às pessoas escolhidas desse lado) e aos administradores; nada do texto em logs ou auditoria (2026-11-29) |
| Participantes dos negócios | Texto das mensagens (livre; pode conter dados pessoais digitados) | Pessoal | Contrato | Tabela `mensagem`, imutável; visível só a quem está no canal e vê o item; avisos e resumos por e-mail **sem o texto**; nada do texto em logs ou auditoria (só tipo de conversa, canal e número de menções) |
| Pessoas do tenant | CPF dentro de **documento gerado de template** (contrato, negócio e oferta) | **Sensível** | Contrato | Desde 2026-12-02 (ADR-0007, adendos; negócio e oferta desde 2026-12-12): nunca nos materiais para as compradoras; nenhum CPF real guardado no template (a revisão troca pela tag ou apaga, e salvar fica bloqueado enquanto houver CPF); só para quem vê dado sensível ("Empresas e pessoas × editar" ou administrador; sem a permissão o campo sai em branco e a tela avisa); gerar com CPF preenchido pede "Confirme que é você" (desde 2026-12-12); cada geração audita "dados sensíveis vistos" de cada pessoa, sem o valor; o arquivo gerado fica com acesso restrito a quem o gerou (e as versões derivadas herdam); o CPF só é decifrado na hora de gerar e nunca vai para log |
| Pessoas do tenant | **Endereço** (logradouro, número, complemento, bairro, cidade, UF, CEP) dentro de documento gerado de template (sócios, signatários e representantes das partes) | Pessoal (comum, não sensível) | Contrato | Desde 2026-12-02: mesmo dado já cadastrado em "Pessoas", sem criptografia por campo; só preenchido para quem tem "Empresas × ver" (como e-mail e cargo); nunca vai para log; não cria campo novo |
| Destinatários de envios para fora do sistema | Nome e e-mail | Pessoal | Contrato (a validar) | Tabela `envio_externo` (2026-12-02): quem recebe, por e-mail, o link com prazo para baixar documentos do data room; visíveis só a quem pode montar o envio, aos coordenadores do vendedor e aos administradores; nunca em logs nem na auditoria (só o código do envio e contagens); token do link, código de 6 dígitos e sessão ficam só como hash; cada download guarda apenas data e item, sem IP |
| Titulares que pedem anonimização | Ligação com a pessoa do cadastro, data, canal e situação do pedido; motivo da recusa (texto livre, deve ser escrito sem dados pessoais) | Pessoal (administrativo) | Obrigação legal (LGPD, art. 18 e 19) | Tabela `pedido_titular` (2026-12-02): sem nome nem outro dado pessoal; depois de atendido, a pessoa só aparece como "Titular anonimizado nº X" |
| Cônjuges das pessoas | Nome e e-mail | Pessoal | Contrato | E-mail para futuras assinaturas eletrônicas e avisos |
| Cônjuges das pessoas | CPF, RG e regime de bens | **Sensível** | Contrato | Criptografados com a chave do tenant |
| Clientes das empresas (quando pessoa física) | Nome e variações de grafia | Pessoal | Contrato (a validar) | Clientes das anonimizações (dominio.md); razão social de pessoa jurídica não é dado pessoal. Desde 2026-11-29: razão social, nome fantasia, variações e grupo criptografados com a chave do tenant (tabela `anonimizacao_cliente`; só o código e o índice cego do grupo ficam legíveis); vistos só por quem criou a anonimização, quem recebeu acesso e os administradores, com auditoria da visualização; nunca na auditoria nem em logs (só os códigos) |
| Funcionários das empresas-alvo | Nome, cargo, data de admissão | Pessoal | Contrato (a validar) | Circulam sobretudo dentro de arquivos de diligência |
| Funcionários das empresas-alvo | CPF, salário | **Sensível** | Contrato (a validar) | Idem; salário **não** é cadastrado na V1 (só nos arquivos) |
| Signatários de documentos | Nome, e-mail | Pessoal | Contrato | Tabela `assinatura` (ADR-0024); enviados à plataforma de assinatura junto com o arquivo, que guarda o documento assinado |
| Usuários | Quem usou a IA externa (id do usuário), com data, funcionalidade, modelo e tokens | Pessoal | Legítimo interesse (controle de custo e limite) | Tabela `uso_da_ia` (2026-12-01); **sem** o texto de perguntas, respostas ou materiais; o id vira nulo se a conta for apagada; o administrador vê só os totais do escritório |
| Testemunhas de ofertas (cartas de intenções) | Nome, e-mail (opcional) | Pessoal | Contrato | Campo `termos.testemunhas` da tabela `oferta` (e das condições copiadas quando a oferta é escolhida); viram tags nos templates de documentos (2026-11-30) |

"A validar": para terceiros que não são parte do contrato (ex.:
funcionários da empresa-alvo), confirmar com o jurídico se a base é
contrato, legítimo interesse ou outra.

## Dados dentro de arquivos

Documentos de diligência contêm dados pessoais de terceiros. Proteção:
armazenamento criptografado em repouso, acesso só por permissão, download
auditado. Sem marca d'água ou bloqueio de download.

## Fluxo para o provedor de IA (ADR-0030)

Saídas de dados pessoais de cadastro para o provedor de IA: a **leitura
por IA no cadastro por documento** ("Ler com IA", só texto mascarado) e, desde
2026-12-12, a **leitura da imagem de documento de identidade** ("Ler a imagem
com IA", adendo ao ADR-0030): a imagem vai **inteira, sem máscara** (CPF, RG,
foto e demais dados visíveis), só com chave própria do tenant (desligada por
padrão, depende do contrato com o provedor), aviso explícito e confirmação a
cada envio; nada da imagem nem da resposta em log; auditoria sem conteúdo.

* **Só com três condições:** chave do provedor no servidor; "contrato de
  tratamento de dados com o provedor assinado" marcado pelo console da
  RGRUBER para o tenant (padrão desligado); e a leitura ligada pelo
  administrador do tenant em Configurações → APIs e IA. Sem o contrato,
  nada sai.
* **O que sai:** só o texto do documento (extraído no servidor ou por OCR,
  nunca o arquivo nem a imagem), com CPF, RG, CNH, passaporte, título de
  eleitor, e-mail, telefone, endereço com número e dados bancários trocados
  por marcadores (`[CPF_1]` etc.) antes do envio (`src/server/ia/mascara.ts`).
  **Nomes de pessoas, cargos e participações saem** (risco aceito pelo
  responsável, condicionado ao contrato). CNPJ não é mascarado.
* **A tabela marcador → valor** fica só na memória do servidor durante o
  pedido; não vai para banco nem para log. Na volta, os marcadores da
  resposta são trocados pelos valores originais e a proposta entra na
  conferência humana de sempre.
* **Registro:** cada leitura conta em `uso_da_ia` (funcionalidade
  `leitura_cadastro`) e gera o evento `documento.lido_por_ia` sem o texto
  (formato, tipo de documento, páginas, tokens). A leitura da imagem conta em
  `uso_da_ia` (funcionalidade `leitura_imagem`) e gera
  `documento.imagem_lida_por_ia` sem conteúdo (tipo de arquivo, páginas,
  tokens, resultado; quem e quando vêm do evento); ligar e desligar a chave
  gera `tenant.ia_leitura_imagem`. As mudanças do console (modelo, limite,
  contrato; desmarcar o contrato desliga as duas leituras) geram
  `evento_plataforma`.

## Retenção e exclusão

* **Retenção:** 10 anos.
* Ao fim do prazo, antes de excluir um deal, gerar **exportação completa
  em PDF** das informações do deal.
* **Pedido de exclusão do titular:** se não houver base legal para recusar,
  **anonimizar** os dados pessoais do solicitante (preservando o histórico
  do processo). Procedimento construído em 2026-12-02 (próxima seção).

## Pedido do titular (LGPD): procedimento

Decisão de 2026-12-02: **anonimizar no lugar** (e não excluir o cadastro, o
que quebraria os registros de negócio). Quem atende: administradores e quem
tem "Empresas e pessoas × atender titular". Tela: Pessoas, detalhe, aba
"Pedido do titular (LGPD)"; a lista de todos os pedidos fica em
Configurações, aba "Pedidos de titulares (LGPD)".

1. **Registrar** o pedido: pessoa, data do pedido, canal (e-mail, telefone,
   carta, presencial, formulário, outro) e quem registrou. O **prazo legal é
   de 15 dias** (art. 19, II) contados da data do pedido; a tela mostra os
   dias que faltam e alerta quando faltam 5 ou menos e quando vence.
2. **Decidir:** *recusar* (com o motivo, escrito sem dados pessoais; nada muda
   no cadastro) ou *atender*. Situações: recebido, atendido, atendido com
   exceções, recusado.
3. **Atender = anonimizar no lugar**, irreversível, só depois de a pessoa
   digitar o nome do titular (a tela mostra antes o que será apagado e o que
   fica):
   * o nome vira "Titular anonimizado nº X" (sequencial por tenant) e ficam
     vazios e-mail, telefone, nacionalidade, estado civil, profissão, data de
     nascimento, endereço, CPF (e o índice cego), RG, documento estrangeiro e
     os dados do cônjuge (nome, e-mail, CPF, RG, regime), **inclusive os
     criptografados**; a pessoa é inativada (salvo quem tem conta);
   * **apagados:** anexos do cadastro (registro e arquivo no armazenamento),
     contas bancárias e chaves Pix, e os vínculos com empresas;
   * o destinatário de envios para fora com o mesmo e-mail também vira o
     titular anonimizado;
   * **continuam:** negócios, participações, tarefas, ofertas etc., agora sem
     identificar a pessoa pelo cadastro.
4. **Exceções por obrigação legal** (LGPD, art. 16, I), gravadas no pedido com
   o que foi mantido: vínculos com empresas que são parte de contrato
   assinado ou com arquivo de contrato; contas bancárias usadas num contrato
   assinado; registros de assinatura eletrônica com o e-mail do titular.
   **Aviso fixo** quando a pessoa participou de negócios: arquivos do data
   room, mensagens e notas internas **não são reescritos** e podem conter o
   nome (anonimizar arquivos é outro assunto, ligado ao OCR e à anonimização
   de documentos).
5. **Conta de usuário:** não é apagada automaticamente; o resultado avisa, e
   o administrador revoga o acesso e exclui a conta em Usuários.
6. **Auditoria:** `pedido_titular.registrado` (canal), `.atendido` (número do
   titular, situação, quantidade de exceções) e `.recusado`; nunca o nome,
   o e-mail ou outro dado pessoal (só ids e o número do titular).

## Auditoria

* Registrar **tudo** o que ocorre no sistema: logins, visualizações,
  downloads, criações, alterações, exclusões, convites, mudanças de
  permissão e visualizações de dados sensíveis.
* Registros de auditoria **sem dados pessoais** no conteúdo: usar IDs
  internos (ADR-0007).
* **Retenção da auditoria:** configurada pela RGRUBER por tenant, no
  console.
* **Rotina de limpeza** com opção de **exportar em PDF e/ou XLSX** o
  período a ser limpo.
* Consulta da auditoria: quem tiver a permissão concedida pelos
  administradores do tenant.
* **Construído (itens 20 e 21, 2026-11-23):** tela **Auditoria** no menu
  Administração (administradores e quem tem "Auditoria × ver"), com filtros
  por período, assunto, pessoa e negócio no endereço, paginação no servidor e
  o evento em linguagem simples (nome de quem fez e do negócio a partir dos
  IDs); rota `GET /v1/auditoria`. Retenção por tenant no console (12 a 240
  meses, padrão 60). Limpeza com exportação em PDF ou XLSX **simulada**:
  exporta os eventos além da retenção, com marca de demonstração, e nada é
  apagado (auditado como `auditoria.exportada`).
