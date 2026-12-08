# MNA: backlog (versão 8 do arquivo, 2026-12-07)

Checklist do que ficou fora da versão 1. Todo item declarado "fora da
versão 1" é anotado aqui. A ordem é a de trabalho:

1. **Testar primeiro:** o que já foi construído e falta conferir na tela.
2. **Versão cliente:** o que vai para os primeiros clientes pagantes,
   dividido por esforço.
3. **Versão futura:** depois dos primeiros clientes.

No fim ficam as decisões a implementar e as dúvidas. O que já foi feito
fica em `dominio.md` e no histórico do git (inclusive as versões anteriores
deste arquivo, com a lista do que foi concluído depois da V1).

Esforço estimado na escala do `escopo-v1.md`: **P** (pequeno), **M**
(médio) e **G** (grande). Entre colchetes, o assunto.

## 1. Testar primeiro

O passo a passo de cada bloco, com as caixas para marcar, está em
`testes-manuais-2026-12.md` (versão 2 de 07/12; saíram os blocos já
aprovados). Use o escritório fictício "exemplo" (`demo@exemplo.test`) para
tudo o que não for só o lado vendedor.

1. **Login e segurança da conta:** Google e Microsoft (com a criação dos
   aplicativos); bloqueio na 6ª senha errada; "Confirme que é você".
2. **Templates:** CPF, endereços, selo do template, templates nas etapas.
3. **Cadastro por documento:** DOCX, imagem e escaneado; "Ler com IA".
4. **Mensagens e e-mails:** mensagem por e-mail; e-mails do escritório
   (ADR-0032); aviso de documento novo, inclusive a regra do aviso na
   decisão da anonimização.
5. **IA:** OnePager teaser → "Gerar com IA".
6. **Lado comprador (sigilo):** inclui a liberação ao lado comprador com
   dupla checagem.
7. **Data room e anonimização:** OCR, aviso de escaneado, sigla de 2
   letras, envio para fora.
8. **Segurança (revisão manual).**

## 2. Versão cliente

### Para colocar no ar (configuração, sem código)

- [ ] [IA] Configurar `ANTHROPIC_API_KEY` (chave paga da Anthropic) no
      ambiente do cliente e assinar o contrato de tratamento de dados com o
      provedor antes de ligar a IA para clientes (ADR-0023, regra 13).
      Modelo e limite diário ficam no console (Inteligência artificial);
      `IA_MODELO` e `IA_LIMITE_DIARIO` no ambiente são só reserva.
- [ ] [IA, ADR-0030] Leitura por IA no cadastro para clientes: marcar no
      console "Contrato de tratamento de dados com o provedor assinado" de
      cada escritório só depois do contrato e da revisão jurídica.
- [ ] [Busca, ADR-0031] Produção: pgvector 0.8 ou mais novo no Neon e o
      modelo de embeddings incluído no build (ou num servidor próprio).
- [ ] [Assinatura] Plano com API na ZapSign para o ambiente de produção e
      token de produção em Configurações → Assinatura Eletrônica de cada
      escritório (ADR-0024); cadastrar o endereço do aviso automático.
- [ ] [Acesso] Criar os aplicativos no Google Cloud e no Microsoft Entra
      para o login social (já construído; passo a passo em
      autenticacao-e-sessao.md e no bloco 1 do roteiro) e pôr as variáveis
      no ambiente.
- [ ] [Documentos] Servidor do editor de DOCX (OnlyOffice) em produção:
      servidor dedicado na mesma região dos dados, `EDITOR_DOCX_*` no
      ambiente e licença paga se passar do limite de edições simultâneas
      da edição gratuita (ADR-0026).
- [ ] [E-mail, ADR-0032] Remetente com o domínio do escritório na
      produção: integração com a API do Amazon SES (pendência em
      `pendencias.md`).

### Esforço P

- [ ] [Documentos] OCR também em DOCX/PPTX que têm texto **e** imagens
      (hoje só lê as imagens quando o arquivo não tem texto nenhum) e em
      imagens EMF/WMF/TIFF; reler os DOCX já enviados antes de 07/12.
- [ ] [Qualidade] Teste que confere se as chaves de erro devolvidas pelos
      serviços (`erro: "..."`) existem no arquivo de mensagens (em
      07/12 achamos `negocios.erros.fechado`, que não existia).
- [ ] [Segurança] **Strix (simulação de ataque): retomar depois** (decisão
      de 2026-12-04, opção 3). A skill `simular-ataque` está pronta: o
      raciocínio estendido fica desligado e o Strix recebe a sessão pronta do
      usuário fictício (`pnpm sessao:teste`). Resultado das rodadas de
      2026-12-04 (relatório em `docs/seguranca/strix-2026-12-04.md`):
      - a rodada curta (US$ 1,39) não conseguiu entrar e testou só a parte
        pública;
      - a rodada completa e logada (US$ 2,02) foi barrada pelos filtros de
        segurança da Anthropic ("Cyber safeguards"), sem achados.

      Para retomar, há dois caminhos, ambos decisão do responsável:
      inscrever-se no **Cyber Verification Program** da Anthropic
      (gratuito, com aprovação) ou usar outro provedor de IA no Strix (outra
      conta, chave e contrato). Até lá vale a revisão manual (bloco 8 do
      roteiro). As rodadas deixaram 3 tarefas de teste com título "zz" no
      tenant "exemplo".
- [ ] [Segurança] Observações do Strix, sem login:
      - desligar o cabeçalho `X-Powered-By: Next.js` (`poweredByHeader:
        false` no `next.config.ts`);
      - conferir num build de produção (`pnpm build && pnpm start`) que o
        erro 500 não mostra stack trace (S1) e que o cabeçalho
        `x-middleware-rewrite` não expõe a rota interna (S6);
      - avaliar exigir login para `/api/docs` e `/api/openapi.json` em
        produção (S7).
- [ ] [Busca, ADR-0031] Modelo da busca por assunto: o atual (e5-small)
      acertou 4 de 6 numa amostra pequena; o e5-base acertaria 6 de 6. Os
      dois rodam no nosso servidor, sem custo de IA por uso; o e5-base é
      maior (~1,1 GB em vez de ~470 MB), mais lento para indexar e exige
      vetores maiores (`vector(768)`), migração e reindexação. Depois,
      apagar de `.cache/modelos` o que não for usado.
- [ ] [IA] Conferir o link "Uso e custo no painel do provedor" do console
      (`platform.claude.com/usage`, ainda não verificado).
- [ ] [Segurança] Pendências da revisão de 2026-12
      (`docs/seguranca/revisao-2026-12.md`), a decidir: registro aberto de
      apps OAuth com nome livre (M2, risco de phishing na tela de
      autorização); descoberta de conta pelo tempo de resposta (B4); textos
      livres da outra parte chegando à IA pelo MCP (B5). Restos técnicos:
      segredo separado do OnlyOffice e validade do aviso de salvar (B1);
      conferir tenant nos demais ids vindos do cliente (B2); POST
      pré-assinado com limite de tamanho e limpeza dos `.envio` (A2);
      extração de texto no Inngest (A3); nonce na CSP e cabeçalhos em
      `/api/auth` e `/api/mcp` (M1).
- [ ] [Produção - Piloto] Programar antes de dados reais: AWS KMS para a
      chave-mestra, antivírus real (GuardDuty), e-mail com autenticação
      (SES/Resend), envio de anexos acima de ~4,5 MB direto ao
      armazenamento; ver `producao.md`.
- [ ] [Testes] Ajustar o teste de navegador `e2e/console-e-tenant.spec.ts`:
      "Salvar permissões" e "Excluir perfil" agora abrem o "Confirme que é
      você" (2026-12-02).
- [ ] [Acesso] "Confirme que é você" para quem entra só com Google ou
      Microsoft (sem senha nem 2FA): hoje a tela pede para cadastrar uma
      passkey ou um autenticador; avaliar confirmar entrando de novo pelo
      provedor.

### Esforço M

- [ ] [Segurança] **Passkey ou autenticador obrigatório para todos + lista
      de IPs opcional por escritório** (pedido de 2026-12-07). Hoje o
      segundo fator é obrigatório só para administradores; passa a valer
      para todos os usuários (passkey ou código do autenticador), de modo
      que uma senha vazada sozinha não basta para entrar. Além disso, cada
      escritório pode cadastrar, em Configurações, os IPs do escritório e da
      VPN dele: a equipe interna só entra a partir desses endereços,
      enquanto compradores, assessores e convidados continuam entrando de
      qualquer lugar (com o segundo fator). Sem lista cadastrada, nada muda.
      Exige ADR antes de começar.
- [ ] [Primeiro acesso] **Tour guiado no primeiro acesso** (aprovado para a
      V1 em 2026-12-07, com as respostas às 14 perguntas do protótipo
      `docs/design/tour-guiado-v1.html`).
- [ ] [Materiais] **Envio para fora, o que sobrou:** o envio por link com
      prazo já cobre versões do data room, e-book e OnePager. Faltam o
      **pedido de documentos** (planilha respondida) como item do envio e o
      aviso por **e-mail** ao aprovador (hoje só o sino). O envio por anexo
      no e-mail (alternativa B) não foi escolhido.
- [ ] [OCR, ADR-0029] **Anonimização de imagens e PDFs escaneados:** hoje o
      sistema só detecta nomes de clientes depois do OCR e avisa quem
      enviou; falta gerar a imagem anonimizada (tapar os nomes dentro da
      imagem com tarja + código, como já é feito no texto do PDF) e
      segurar a versão até a decisão (hoje a imagem fica disponível
      enquanto o OCR roda). Caso real de 2026-12-07: PDF com uma tabela de
      texto (anonimizada) e outra tabela colada como imagem (nomes como
      "ATLAN" e "KS" ficaram visíveis). Prioridade alta: é o risco de
      vazamento para o lado comprador que mais preocupa o responsável.
- [ ] [Assinatura] **Atualização automática das assinaturas:** em
      Configurações → Prazos, campo com a frequência (ex.: a cada 1, 4 ou 24
      horas) e o horário permitido para o sistema consultar sozinho a
      situação dos envios pendentes (o mesmo que o botão "Atualizar
      situação"), por tarefa em segundo plano (ADR-0015); para de consultar
      quando o envio termina ou expira.
- [ ] [Templates] Versão de material "em preparação" só em Word, se
      pedirem (hoje o material gerado de template grava o PDF; "Converter em
      PDF" continua valendo para qualquer Word).
- [ ] [Ofertas] "Editar no navegador" direto no aviso de documento gerado a
      partir da oferta (hoje: baixar; a edição fica no data room).
- [ ] [Documentos] Documentos padrão das etapas: cópia para cada negócio
      (editável por deal), obrigatório/opcional e pendência na etapa,
      API/MCP e escolha de campos livres ao gerar da etapa (hoje usa o
      exemplo do modelo).

### Esforço G

- [ ] [IA, ADR-0031] **IA externa, etapa 2: perguntas sobre o conteúdo dos
      documentos.** Exemplo: "Quais contratos deste negócio têm cláusula de
      não concorrência e por quanto tempo?". A busca por assunto (já feita,
      local) acha os trechos; a IA externa leria esses trechos e escreveria
      a resposta, citando os documentos. Como os trechos podem ter nomes e
      dados pessoais, exige novo ADR, contrato com retenção zero e revisão
      jurídica (ver "Dúvidas pendentes": é o mesmo assunto).

## 3. Versão futura

- [ ] [Funcionalidades simuladas] Tornar reais as que ainda aparecem como
      "Simulada (demonstração)" em Sobre → Funcionalidades (itens da V1
      cuja ordem ficou para depois da demonstração, `escopo-v1.md`); mover
      para a versão cliente as que o piloto precisar:
  - [ ] **Diagrama das etapas** (item 10).
  - [ ] **Limpeza da auditoria com exportação** (item 21).
  - [ ] **Tarefas automáticas e gatilhos** (itens 28–29).
- [ ] [Anonimização] **Melhorar os vários cenários:** revisar, com casos
      reais, os formatos e situações em que a anonimização ainda falha ou
      pede ajuste manual (tabelas, imagens, siglas, nomes compostos,
      várias anonimizações no mesmo negócio).
- [ ] [Valuation] **Tabela de beta e prêmios também por escritório**
      (decisão de 2026-12-01: opção C). A tabela da RGRUBER no console
      continua sendo o padrão; cada escritório pode ter a sua em
      Configurações → Valuation (com atalho na aba WACC do valuation), que
      vale no lugar da padrão número a número. Permissão nova "Valuation ×
      referências de mercado". No WACC, cada número sugerido mostra a fonte
      ("RGRUBER" ou "do escritório") e a data. Alternativas descartadas: só
      no console (A) e só por escritório (B).
- [ ] [Valuation] Provedor pago de dados de mercado (opção B do WACC, com o
      primeiro cliente pagante; detalhes em "Decisões tomadas").
- [ ] [Valuation] Integração direta com sistemas contábeis para importar
      números.
- [ ] [OCR, ADR-0029] Páginas de PDF sem imagem única (escaneadas em
      pedaços ou vetoriais com texto convertido em curvas) não são lidas;
      rasterizar a página exigiria biblioteca nativa. Também: idiomas além
      do português, motor de melhor qualidade como segunda opção (AWS
      Textract, após avaliar a LGPD) e OCR de mais páginas no cadastro por
      documento (hoje lê só as 8 primeiras páginas de um escaneado, para a
      pessoa não esperar demais na tela, e avisa que a leitura foi
      parcial; no data room, em segundo plano, são 30 páginas).
- [ ] [Integrações] Sistemas externos consumindo a API (a identificar; o
      esforço depende de quais forem).
- [ ] [API] Pendências: escrita de cadastros (empresas, pessoas, negócios)
      e envio de arquivos pela API, webhooks, chave somente leitura e
      limite de chamadas por chave.
- [ ] [IA] **Chave da IA por escritório:** workspace da Anthropic por
      tenant, com teto de gasto; automatizar a criação e a configuração
      pelo console se a API de administração da Anthropic permitir
      (confirmar). Hoje a chave é uma só no servidor e o consumo é contado
      pelo sistema (decisão menor "Consumo da IA", 2026-12-01).
- [ ] [Negócios] **Exportação completa do negócio em PDF** (item 22 da V1):
      dados, etapas, documentos, ofertas, tarefas e mensagens com o sigilo
      de quem exporta; retirada da tela em 2026-11-30 até ser feita por
      completo (o código das mensagens na exportação já existe).
- [ ] [Acesso] Redefinição de 2FA aprovada pelos administradores dos outros
      tenants que exigem 2FA da pessoa, sem precisar da RGRUBER.
- [ ] [Acesso] Modelos de perfis mantidos pela RGRUBER no console, que os
      tenants existentes podem importar ou atualizar.
- [ ] [Idiomas] Traduções para inglês e espanhol (base pronta, ADR-0020).
- [ ] [White label] Domínio próprio do cliente (ex.: `mna.cliente.com.br`).
- [ ] [Assinatura] **Assinatura pelo GOV.BR:** acompanhar a abertura da API
      do assinador do ITI para empresas privadas (anunciada, ainda sem
      regras publicadas); quando houver, entra como outra plataforma do
      módulo único (ADR-0024).
- [ ] [Assinatura] **Guardar o PDF assinado como nova versão no data
      room:** quando todos assinam, o sistema baixaria sozinho o PDF
      assinado da ZapSign e o gravaria como nova versão do documento (com o
      selo "Assinado"). Hoje o PDF assinado fica na ZapSign e é baixado sob
      pedido, pelo botão do envio de assinatura.
- [ ] [Ofertas] Importar a carta pela API v1 e pelo MCP (hoje só pela
      tela); PDF escaneado (sem texto) ainda não passa pelo OCR nesse fluxo
      (o OCR do ADR-0029 cobre data room e cadastro por documento).

## Decisões tomadas (a implementar)

* **WACC — provedor pago de dados de mercado** (decisão de 2026-11-29,
  opção B, quando houver o primeiro cliente pagante): contratar um provedor
  com API de dados brasileiros (curva de juros e NTN-B, betas setoriais de
  empresas listadas na B3, prêmio de risco Brasil e múltiplos de transações
  comparáveis). O que avaliar na escolha: cobertura do setor dos clientes,
  frequência de atualização, licença para exibir os números dentro do
  sistema e no PDF do valuation (redistribuição), custo por usuário ou por
  consulta, SLA e contrato (LGPD: só dados de mercado, nenhum dado de
  cliente sai). Como entra: um módulo único de "dados de mercado" com dois
  fornecedores possíveis (tabela da RGRUBER ou provedor pago), escolhido
  por configuração, sem mudar as telas; cache diário no servidor; cada
  número mostra a fonte e a data. Exige ADR na hora da contratação. (Já
  feito: taxa livre de risco do Banco Central e tabela de referência no
  console; o aviso de que os valores iniciais são exemplos está na ajuda do
  WACC e na tela "Referências de mercado".)

## Dúvidas pendentes

* **Camada extra de acesso antes da produção** (pergunta de 2026-12-07):
  caminho anotado na versão cliente (passkey ou autenticador para todos +
  IPs opcionais por escritório). Confirmar a escolha e registrar o ADR
  antes de implementar.
* **IA externa, etapa 2 (IA completa)**, inclusive as perguntas sobre o
  conteúdo dos documentos (Esforço G): exigem novo ADR, contrato com
  retenção zero e revisão jurídica (a etapa 1 foi decidida no ADR-0023; a
  etapa 1,5, só o texto do e-book teaser com apelidos para o OnePager, no
  adendo de 2026-12-01).
