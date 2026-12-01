# Decisões menores (sem ADR próprio)

Decisões pequenas e fáceis de reverter, que não pedem um ADR completo. As
decisões de arquitetura ficam nos ADRs, resumidos em [README.md](README.md).
Os links abaixo partem desta pasta.

| Tema | Decisão | Data |
|---|---|---|
| Finais de linha | LF em todos os arquivos (`.gitattributes`) | 2026-11-16 |
| Tema visual padrão | Identidade RGRUBER ([docs/marca/rgruber](../marca/rgruber/README.md)) | 2026-11-16 |
| Nome do produto | Sempre por configuração (`PRODUCT_NAME`), nunca escrito em telas e e-mails | 2026-11-17 |
| Região do banco | Produção na mesma região dos arquivos (São Paulo) | 2026-11-17 |
| Região das funções | Funções da Vercel em São Paulo (`gru1`), na mesma região do banco | 2026-11-17 |
| Resumos automáticos | Módulo único de resumo; local e demonstração com resumo local sem IA (nada sai do servidor); produção: IA ou local, a decidir | 2026-11-17 |
| Funcionalidades simuladas | Configuração por funcionalidade (real ou simulada); simulada sempre com aviso visível; a aplicação recusa iniciar em produção com funcionalidade simulada | 2026-11-17 |
| Hooks do Claude Code | Após editar: Prettier + ESLint no arquivo (e aviso de CLAUDE.md > 80 linhas); após `pnpm add`: aviso de pacotes bloqueados; antes de commit: varredura de segredos; ao encerrar: tipos + testes ([.claude/hooks](../../.claude/hooks)) | 2026-11-17 |
| Checklist ASVS | 253 requisitos L1/L2 classificados em [docs/seguranca/asvs-checklist.md](../seguranca/asvs-checklist.md) | 2026-11-17 |
| Entrada de desenvolvimento | Só e-mail, ligada por variável, só em `*.localhost`; a aplicação recusa iniciar em produção com ela ([autenticacao-e-sessao.md](../projeto/autenticacao-e-sessao.md)) | 2026-11-18 |
| Consulta de CNPJ e CEP | BrasilAPI (CNPJ, com quadro de sócios; CNPJ.ws de reserva e resultado guardado 24 h na memória, ajuste de 2026-11-19) e ViaCEP (CEP, com a BrasilAPI de reserva); gratuitos, sem chave; consulta pelo servidor; fora do ar, preenchimento manual | 2026-11-18 |
| Layout das áreas logadas | Inspirado no tema de referência indicado pelo responsável: menu lateral recolhível, cabeçalho sem fundo com paleta de comandos (Ctrl K), mensagens, sino e foto; menu do usuário no rodapé do menu lateral (ajuste de 2026-11-23); rodapé discreto; modo claro e escuro por usuário; menu lateral com grupos e favoritos guardados no banco | 2026-11-19 |
| Nome do processo em PT-BR | "Negócio" nas telas, e-mails e textos; "deal" só como nome interno (código, banco, documentação) | 2026-11-19 |
| Listas | Paginação numerada no servidor (25 por página; 10, 50 ou 100), total visível, ordenação por coluna; página, busca, filtros e ordem no endereço; componente único para todas as listas | 2026-11-19 |
| Telas de cadastro grandes | Abas por assunto, um único Salvar, aba com erro sinalizada e aberta sozinha, aba no endereço; criação com formulário curto e o restante nas abas | 2026-11-19 |
| Usuários e acesso | Usuários, Perfis e Auditoria num item só do menu (Administração), com abas no topo das três telas | 2026-11-23 |
| Tela do negócio | Abas verticais em grupos (Negócio, Trabalho, Comercial), como o painel do kanban; atalho único "Compradoras e ofertas" na etapa de prospecção; Resumo em consulta + Dados gerais; Etapas abre na linha do tempo (ajustes de 2026-11-24) | 2026-11-23 |
| E-book e OnePager no data room | Cada versão é uma versão de documento (categorias próprias); o fluxo de revisão, aprovação e liberação fica por cima; liberar dá acesso ao comprador no data room | 2026-11-24 |
| Funil de compradoras | Padrão do kanban de negócios na largura toda; coluna opcional "Preparação" com os teasers; atalhos de materiais e ofertas nos cabeçalhos; gaveta à direita; sem aba E-book | 2026-11-24 |
| Linhas das listas | Linha destacada ao passar o mouse em todas as tabelas; nas listas principais, a linha inteira abre o registro; seletor "Por página" único (10, 25, 50, 100) | 2026-11-23 |
| Pergunte ao sistema (V1) | Simulado sem IA: entende a pergunta por palavras-chave e responde com os serviços e as permissões de sempre; nada sai do servidor; IA externa decidida no ADR-0023 (etapa 1) | 2026-11-25 |
| Tela "Sobre" e foto no topo | "Sobre" no menu do usuário, com abas Versão (número em `src/config/versao.ts`), Segurança (o que é criptografado, sem detalhes que ajudem ataque) e Funcionalidades (reais e simuladas); foto do usuário também no topo, ao lado das notificações, abrindo o mesmo menu do rodapé lateral | 2026-11-26 |
| Lançador de módulos | Ícone de grade no cabeçalho com os módulos que a pessoa pode ver (os itens do menu) e "Outras aplicações" configuradas em `src/config/aplicacoes.ts`, abrindo em nova aba | 2026-11-26 |
| Valores em reais | Campo com máscara único (`CampoDeValor`: digita só números, "R$" à esquerda) em contratos, ofertas e valor estimado do negócio | 2026-11-26 |
| Documentação da API | Página de referência amigável dentro do sistema (`/api/referencia`, Scalar servido pelo próprio pacote, sem CDN, sem IA, sem telemetria e sem fontes externas), com o guia de integração como introdução (`src/server/api/guia-da-api.ts`); Swagger mantido como versão técnica; mesma regra de produção (`API_DOCS_ENABLED`); nas Chaves de API, botão "Como usar a API" abre as instruções numa janela. Escolha entre: dentro do sistema, GitHub Pages ou os dois | 2026-11-27 |
| MCP | Servidor MCP só de leitura na própria aplicação (`/api/mcp`, JSON-RPC sobre HTTP), só com chave de API, mesmas permissões e auditoria da API; aba "APIs e MCP" com guia de conexão (Claude Code e Claude Desktop); OAuth para claude.ai e ChatGPT decidido no ADR-0028 (construído em 2026-11-30) | 2026-11-29 |
| Configurações | Um item de menu "Configurações", com abas **verticais** em dois grupos (Tenant; Cadastros auxiliares), em ordem alfabética dentro de cada grupo (ajuste de 2026-11-23); cadastros auxiliares em tabela, com as ações em colunas e inclusão na última linha ("Adicionar") | 2026-11-19 |
| Mensagens por e-mail | "Enviar também por e-mail" manda só um aviso com o link da conversa (o texto fica no sistema); permissão própria "Mensagens × enviar por e-mail", somada às regras da conversa | 2026-11-30 |
| OnePager a partir do e-book | Proposta pelo resumo local, sem IA, sempre revisada; "Gerar com IA" ao lado, só no teaser, pela etapa 1,5 da IA externa (adendo de 2026-12-01 ao ADR-0023) | 2026-11-30 |
| Consumo da IA | Contagem própria: cada chamada à IA grava os tokens devolvidos pela API (entrada, saída, cache) por tenant, com data, funcionalidade, modelo e usuário, sem conteúdo; custo estimado pela tabela de preços por modelo em `src/config/precos-da-ia.ts` (com data da consulta); ícone de consumo nas telas com IA: administrador vê tokens e custo de hoje e do mês, limite e modelo; os demais, só quantos usos restam hoje. Limite diário único por tenant (perguntas + OnePager). Escolha entre: contagem própria ou relatório oficial da API de administração da Anthropic | 2026-12-01 |
| IA sob demanda | Resposta local primeiro, botão Melhorar resposta com IA: no "Pergunte ao sistema" (tela principal e Ctrl K), toda pergunta é respondida pelo motor local (sem IA, sem custo); com a IA ligada no escritório e a chave configurada, a resposta ganha o botão, com os usos que restam hoje; só o clique refaz a pergunta pela IA (regras da etapa 1, limite diário, consumo, auditoria sem texto); se a IA falhar, fica a resposta local com aviso. O "Gerar com IA" do OnePager já era sob demanda | 2026-12-01 |
| E-book para quem entra depois | Quem entra na equipe de uma compradora depois que uma versão do e-book foi liberada a ela vê a versão na lista, mas só baixa quando o vendedor libera de novo para aquela compradora (direito gravado por pessoa na liberação) | 2026-12-01 |
