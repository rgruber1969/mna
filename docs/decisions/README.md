# Decisões de arquitetura

Resumo das decisões de **plataforma** (reaproveitáveis em qualquer
projeto). Contexto, alternativas e prós e contras ficam em cada ADR (formato
MADR, ver ADR-0001). Regras específicas da aplicação ficam no `CLAUDE.md` do
projeto e em `docs/projeto/`.

## Decisões em vigor

| ADR | Tema | Decisão |
|---|---|---|
| [0001](0001-registrar-decisoes-de-arquitetura-com-adrs.md) | Registro de decisões | ADRs MADR + este resumo |
| [0002](0002-pasta-de-trabalho-local-e-backup.md) | Pasta e backup | `C:\dev\<nome>`; commits frequentes; GitHub privado como backup; dados locais em backup criptografado numa pasta de nuvem fora do Git, com rotação (adendos) |
| [0003](0003-banco-de-dados-postgresql-neon-docker.md) | Banco | PostgreSQL; Neon (produção), Docker (local) |
| [0004](0004-linguagem-e-framework-typescript-nextjs-hono.md) | Stack | TypeScript; Next.js + Hono com OpenAPI via Zod; camada de serviços |
| [0005](0005-autenticacao-better-auth.md) | Autenticação | Better Auth, dados no nosso banco |
| [0006](0006-baseline-de-seguranca-asvs-nist-lgpd.md) | Segurança | ASVS 5.0 nível 2 + NIST 800-63B + LGPD |
| [0007](0007-protecao-de-dados-pessoais.md) | Dados pessoais | Classificação; sensíveis criptografados; logs sem dados pessoais; CPF em documento gerado de template (contrato, negócio e oferta; nunca nos materiais), para quem vê dado sensível, auditado e com acesso restrito; nenhum CPF real guardado em template (adendos) |
| [0008](0008-organizacao-das-instrucoes-do-claude-code.md) | Instruções do Claude | CLAUDE.md como índice; `docs/projeto/`; rules; skills |
| [0009](0009-multi-tenant-banco-unico-com-rls.md) | Multi-tenant | Banco único, `tenant_id` + RLS |
| [0010](0010-white-label-tokens-por-tenant.md) | White label | Tokens limitados por tenant; tokens semânticos obrigatórios; logos PNG/JPG/WebP e e-mail com logo; paleta 2 + 1 com cor de destaque por tenant e cores de situação fixas (adendos) |
| [0011](0011-enderecos-subdominio-por-tenant-e-console.md) | Endereços | Subdomínio por tenant; console `admin.` na mesma aplicação |
| [0012](0012-armazenamento-de-arquivos-s3.md) | Arquivos | Protocolo S3: RustFS (local) / R2 / S3 São Paulo |
| [0013](0013-modelo-de-permissoes.md) | Permissões | Perfis configuráveis, por função (lado vem do papel); participação com alcance; lista de acesso de quem cria; negado por padrão; aprovador individual da liberação ao lado comprador (adendo) |
| [0014](0014-envio-de-email.md) | E-mail | Mailpit / Resend / SES São Paulo |
| [0015](0015-tarefas-em-segundo-plano-inngest.md) | Tarefas em segundo plano | Inngest; lógica separada da orquestração; só identificadores |
| [0016](0016-antivirus-nos-uploads.md) | Antivírus | Simulado (local/demo), GuardDuty (produção); ClamAV na produção restrita v0 (adendo); download só após "Disponível" |
| [0017](0017-gestao-de-chaves-de-criptografia.md) | Chaves | Envelope com chave por tenant em todos os ambientes; chave mestra no `.env` / Vercel (fora da produção) ou AWS KMS (produção); anexos de cadastro também criptografados (adendo) |
| [0018](0018-ferramentas-de-desenvolvimento.md) | Ferramentas | Drizzle; shadcn/ui + Tailwind; Vitest + Playwright; ESLint + Prettier; pnpm |
| [0019](0019-identidade-unica-e-vinculo-por-tenant.md) | Identidade | Conta única + vínculo por tenant (tabelas próprias, RLS); sessão única por endereço |
| [0020](0020-internacionalizacao-preparada-desde-a-v1.md) | Idiomas | Base de idiomas (next-intl) desde a V1, só português; textos em arquivos de mensagens; idioma por usuário |
| [0021](0021-leitura-de-documentos-para-cadastro.md) | Leitura de documentos | Local sem IA (texto do PDF, CNPJ/CPF, base pública), sempre com conferência; IA depois no mesmo módulo |
| [0022](0022-busca-por-conteudo-dos-documentos.md) | Busca em documentos | Texto extraído no servidor, no banco com índice em português; só versões visíveis à pessoa; escaneados depois (OCR) |
| [0023](0023-ia-externa-etapa-1-dados-nao-pessoais.md) | IA externa (etapa 1) | Perguntas ao sistema com IA externa só com dados não pessoais e apelidos; ligada por tenant; motor local de reserva; porta única no Ctrl K; etapa 1,5: texto do teaser com apelidos para propor o OnePager, com confirmação (adendo) |
| [0024](0024-assinatura-eletronica-modulo-unico-zapsign.md) | Assinatura eletrônica | Módulo único por plataforma, começando pela ZapSign; configuração e token criptografado por tenant; situação sempre consultada na API |
| [0025](0025-editor-completo-de-tema.md) | Editor de tema | Modo avançado: todos os tokens de cor semânticos, claro e escuro, só #RRGGBB, contraste verificado ao salvar, prévia e volta ao padrão |
| [0026](0026-edicao-de-docx-no-navegador-onlyoffice.md) | Edição de DOCX | OnlyOffice Docs em servidor próprio; trocas assinadas (JWT); salvar cria nova versão no data room |
| [0027](0027-templates-de-documentos-com-tags.md) | Templates | Word com tags {{grupo.campo}} (docxtemplater); PDF convertido pelo editor, com revisão; tags propostas por registro de base ou por contexto, sempre conferidas; campos livres preenchidos ao gerar; destinos como tipos (negócio, oferta, contrato, materiais); gerar em PDF ou Word; editor nas telas (adendos) |
| [0028](0028-oauth-no-mcp-com-better-auth.md) | OAuth no MCP | Servidor OAuth do próprio Better Auth (PKCE, registro dinâmico), token por tenant agindo como o usuário, só leitura; chave de API continua |
| [0029](0029-ocr-local-tesseract-em-segundo-plano.md) | OCR | Tesseract local (WASM, português) em segundo plano pelo Inngest, uma vez por versão; alimenta busca, cadastro por documento e anonimização: versão com imagem retida, tarja com código proposta nas imagens e conferida por quem enviou (adendo) |
| [0030](0030-leitura-por-ia-no-cadastro-com-identificadores-mascarados.md) | Leitura por IA no cadastro | IA lê o texto com CPF, RG e outros identificadores mascarados; proposta sempre conferida; ligada por tenant só após a administração marcar o contrato com o provedor; leitura da imagem de documento de identidade pela IA como opção separada, com aviso (adendo) |
| [0031](0031-busca-por-assunto-com-embeddings-locais.md) | Busca por assunto | Embeddings calculados no servidor (e5-base desde o adendo, Inngest) e pgvector; nada sai; só versões visíveis |
| [0032](0032-textos-de-email-por-tenant-e-remetente-com-dominio-proprio.md) | Textos e remetente dos e-mails | Introdução e assinatura editáveis por tenant (texto puro); remetente com domínio do tenant pelo provedor da plataforma (DKIM no DNS do tenant); sem SMTP do tenant |
| [0033](0033-lista-de-ips-por-tenant-com-marcacao-por-perfil.md) | Lista de IPs | Opcional por tenant; perfil marcado "só entra pela rede do escritório"; sem lista nada muda; não deixa trancar quem salva; console limpa |
| [0034](0034-producao-restrita-em-servidor-gratuito.md) | Produção restrita (v0) | Máquina gratuita da Oracle em São Paulo (contêineres, HTTPS automático); Neon gratuito; S3, KMS e SES em São Paulo; ClamAV; ~US$ 1–3/mês; conta da AWS pelo cadastro padrão, nunca "AWS (new)"; Oracle em "Pay As You Go" por falta de capacidade gratuita, com orçamento (adendos) |

## Premissas de arquitetura

* **Camada de serviços única:** telas, API e MCP só chamam serviços.
* **API REST desde a versão 1**, com OpenAPI/Swagger gerado do código.
* **Preparada para MCP:** mesmas operações e regras da API.
* **Autenticação ≠ autorização:** agente de IA nunca vê mais que o usuário.
* **Padrão × política:** padrões no ADR-0006; políticas no projeto.

## Em discussão

| Tema | Situação |
|---|---|

## Decisões menores (sem ADR próprio)

Ficam em [decisoes-menores.md](decisoes-menores.md) (uma linha por decisão, com data).

## Substituídas

Nenhuma até o momento.
