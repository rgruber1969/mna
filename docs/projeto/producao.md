# MNA: publicação em produção para o piloto (tenant BT)

Guia para colocar o sistema no ar com **dados reais** do cliente piloto
(escritório de advocacia, tenant BT, **não pagante**), gastando o mínimo
necessário para manter os dados seguros. Baseado nos ADRs 0002, 0003, 0006,
0007, 0011, 0012, 0014, 0015, 0016, 0017, 0023, 0026 e 0028, em
`ambientes-e-dominios.md`, `pendencias.md` e `autenticacao-e-sessao.md`.

* **Fora deste guia:** assinatura eletrônica (ZapSign, ADR-0024).
* **Preços:** consultados em **2026-12-01**, em US$, sem impostos. Preço
  marcado "a confirmar" não pôde ser conferido na página oficial; conferir
  no painel do provedor (ou na calculadora da AWS) antes de contratar.
* **Este documento não decide nada:** as escolhas em aberto estão na
  seção 6, com recomendação, para o responsável decidir.
* **Duas fases:** a seção 0 é a **Produção - Piloto** (caminho gratuito
  recomendado em 2026-12-01). As seções 1, 2, 4 e 5 descrevem a **Produção
  futura** (planos pagos, para clientes pagantes). Os requisitos de
  segurança (seção 3) valem para as duas fases.

---

## 0. Produção restrita (v0), decidida em 2026-12-08

**Substitui a recomendação de piloto abaixo** (ADR-0034). Tenant DRW
(`drw.mna.rgruber.com.br`), 3 pessoas do lado vendedor, dados reais.

| Peça | Escolha | Região | Custo |
|---|---|---|---|
| Aplicação | Máquina gratuita da Oracle Cloud (contêineres + HTTPS automático) | São Paulo | US$ 0 |
| Banco | Neon gratuito + cópia diária criptografada no S3 | São Paulo | US$ 0 |
| Arquivos | AWS S3, privado, com versões | São Paulo | centavos |
| Antivírus | ClamAV na máquina | São Paulo | US$ 0 |
| Chaves | AWS KMS (envelope, chave por tenant) | São Paulo | ~US$ 1/mês |
| E-mail | Amazon SES por SMTP com usuário, senha e TLS | São Paulo | centavos |
| Tarefas | Inngest gratuito (só identificadores) | EUA | US$ 0 |
| Editor de Word (OnlyOffice) | Ligado, contêiner no mesmo servidor | São Paulo | US$ 0 |
| IA externa (etapa 1, "Melhorar a resposta com IA") | Ligada no tenant DRW; só dados não pessoais e apelidos | EUA (Anthropic) | por uso, dos créditos da chave |
| Login Google/Microsoft | Para depois | — | US$ 0 |

**Programado em 2026-12-08** (antes de subir): cofre KMS, ClamAV, SMTP com
usuário, senha e TLS, contêineres de produção e cópia diária do banco. Com
`AMBIENTE=producao`, a aplicação **recusa iniciar** sem KMS, com a chave
mestra no ambiente, com antivírus simulado ou com e-mail sem autenticação e
TLS (`src/instrumentation.ts`). Aceite dos termos de uso: desligado na v0
(ligar na versão cliente). Termo da v0:
[juridico/termo-versao-restrita-v0.md](juridico/termo-versao-restrita-v0.md)
(minuta). Os testes do roteiro de 2026-12 ficam em espera.

### 0.1 Peças programadas

| Peça | Onde | Variáveis |
|---|---|---|
| Ambiente | `src/config/ambiente.ts` | `AMBIENTE=producao` |
| E-mail SES | `src/server/email/transporte.ts` | `SMTP_HOST` (ex.: `email-smtp.sa-east-1.amazonaws.com`), `SMTP_PORT=587`, `SMTP_SEGURANCA=starttls`, `SMTP_USUARIO`, `SMTP_SENHA` (credenciais SMTP do SES, não a senha da conta), `EMAIL_REMETENTE` |
| Cofre KMS | `src/server/services/cripto/cofre-kms.ts` | `CRIPTO_COFRE=kms`, `KMS_CHAVE_ID` (ex.: `alias/mna-producao`), `KMS_REGIAO=sa-east-1`; `CRIPTO_CHAVE_MESTRA` **vazia**; `CRIPTO_CHAVE_INDICE` continua |
| Antivírus | `src/server/services/antivirus.ts` | `ANTIVIRUS=clamav` (o compose já define); ClamAV fora do ar = envio falha, nunca libera sem verificar |
| Cópia do banco | `scripts/banco-copia.mts` | `BACKUP_DATABASE_URL` (papel com BYPASSRLS), `BACKUP_BUCKET`, `BACKUP_REGIAO`, `BACKUP_AVISO_URL` (opcional) |
| Contêineres | `Dockerfile`, `deploy/docker-compose.producao.yml`, `deploy/Caddyfile` | `SITE_ENDERECOS`, `EDITOR_ENDERECO`, `ACME_EMAIL`, `EDITOR_DOCX_SEGREDO` e as demais do `.env.example` |

### 0.2 Publicar a v0 (passo a passo, na ordem)

1. **Contas com 2FA:** Oracle Cloud, AWS, Neon, Inngest; credenciais no
   gerenciador de senhas.
2. **AWS São Paulo (`sa-east-1`):**
   * S3: bucket de arquivos (privado, com versões) e bucket de cópias do
     banco (privado, com regra de ciclo de vida apagando cópias com mais de
     35 dias);
   * KMS: uma chave simétrica, alias `alias/mna-producao`;
   * IAM: usuário da aplicação com permissão só nos dois buckets e
     `kms:Encrypt`, `kms:Decrypt` e `kms:GenerateDataKey` nessa chave;
   * SES: domínio verificado (SPF, DKIM, DMARC no Registro.br), saída do
     modo de teste ("sandbox") e credenciais SMTP.
3. **Neon (São Paulo):** projeto, papel da aplicação sem BYPASSRLS (como
   no local), papel de migração e papel da cópia com BYPASSRLS (**a
   confirmar** se o plano gratuito permite criar papel com BYPASSRLS; sem
   isso, o pg_dump do dono recusa as tabelas com RLS forçado e a cópia
   precisa de outra saída, a decidir); `pnpm db:migrar` apontando para o
   Neon.
4. **Máquina Oracle (Ampere, Ubuntu LTS):** só SSH com chave; firewall da
   Oracle e da máquina liberando 80 e 443; Docker; atualização automática
   de segurança (regra 10): `sudo apt install unattended-upgrades` com
   reinício às 04:00 e resumo por e-mail.
5. **Código e variáveis:** clonar o repositório em `/opt/mna`; criar
   `/opt/mna/.env.producao` (modelo: `.env.example`; `chmod 600`).
6. **DNS (Registro.br):** `mna`, `admin.mna`, `drw.mna` e `editor.mna`
   apontando para o IP da máquina.
7. **Subir:** `docker compose -f deploy/docker-compose.producao.yml
   --env-file .env.producao up -d --build`. Na primeira vez o ClamAV leva
   alguns minutos baixando as assinaturas.
8. **Cópia diária:** no cron da máquina (`crontab -e`):
   `10 3 * * * cd /opt/mna && docker compose -f deploy/docker-compose.producao.yml --env-file .env.producao run --rm copia`.
   Testar a restauração num banco vazio (`pnpm banco:copia restaurar`) e
   anotar aqui a data e o resultado.
9. **Monitor de disponibilidade** gratuito chamando `/api/status` (e, se
   quiser, `BACKUP_AVISO_URL` para a cópia); Dependabot ligado no GitHub.
10. **Primeiro acesso:** `console:convidar-admin` dentro do contêiner da
    aplicação; criar o tenant DRW no console; identidade visual
    (`docs/marca/drw/`); IA ligada no tenant.
11. **Teste final** com dados fictícios (envio de arquivo, EICAR bloqueado,
    e-mail chegando, editor de Word, IA) antes dos dados reais.

Teste de restauração da cópia do banco: _ainda não feito_.

### Recomendação anterior do piloto (substituída)

Recomendação para a fase do piloto não pagante. **Conferir planos, regiões e
termos atuais antes de contratar** (mudam com frequência; não verificados na
recomendação).

| Peça | Escolha no piloto | Região | Custo |
|---|---|---|---|
| Aplicação | Google Cloud Run (cota gratuita mensal; exige cartão) | São Paulo | ~US$ 0 |
| Banco | Neon gratuito (se o plano free oferecer São Paulo; senão Supabase gratuito em São Paulo) | São Paulo | US$ 0 |
| Arquivos | Cloudflare R2 (cota gratuita) ou S3 São Paulo | conforme ADR-0012 | ~US$ 0 |
| E-mail | Resend gratuito ou SES | — | ~US$ 0 |
| Tarefas | Inngest gratuito | — | US$ 0 |
| Chaves | AWS KMS (exigido pelo ADR-0017 para dados reais) | São Paulo | ~US$ 1–3/mês |
| Antivírus | AWS GuardDuty Malware Protection for S3 | São Paulo | poucos US$/mês |
| Login Google e Microsoft | Apps no Google Cloud e no Microsoft Entra (gratuitos) | — | US$ 0 |
| OnlyOffice e IA | Desligados no início | — | US$ 0 |

* **Login com Google e Microsoft:** feito pela RGRUBER no Console, **uma
  vez por ambiente** (piloto/produção, demonstração, local usa simulado);
  a cada escritório novo, cadastrar o endereço de retorno dele nos dois
  provedores. Passo a passo na página "Login Google e Microsoft" do
  Console. Não é tarefa do escritório.
* **Riscos a comunicar por escrito ao escritório piloto (termo do piloto):**
  serviços gratuitos sem garantia de funcionamento (pausas, lentidão no
  primeiro acesso, limites); backups mais curtos que os pagos; se algum
  dado ficar fora do Brasil, é transferência internacional (LGPD), com país
  e fornecedor citados; a mudança para a Produção futura acontece antes de
  qualquer uso comercial.
* **Continua obrigatório no piloto:** tudo da seção 3 (contrato e termos,
  KMS, antivírus real, 2FA de administradores, backup testado, logs sem
  dados pessoais) e o que falta programar (seção 5.1).

---

## 1. Resumo (uma página)

**O que sobe:** uma única aplicação (Next.js) que atende o console da
RGRUBER (`admin.`) e o escritório (`bt.`), mais os serviços em volta dela:
banco de dados, armazenamento de arquivos, e-mail, tarefas em segundo plano,
antivírus e cofre de chaves.

**Onde (conforme os ADRs):**

| Peça | Onde | Região |
|---|---|---|
| Aplicação | Vercel (plano Pro) | São Paulo (`gru1`) |
| Banco | Neon (plano Launch) | São Paulo (`aws-sa-east-1`) |
| Arquivos, e-mail, antivírus, chaves | Uma conta AWS | São Paulo (`sa-east-1`) |
| Tarefas em segundo plano | Inngest (plano gratuito) | EUA (só recebe identificadores) |
| Domínio | `mna.rgruber.com.br` no Registro.br (ver pendência 6.1) | n/a |

**Custo mensal estimado:**

| Cenário | Faixa por mês |
|---|---|
| **Mínimo obrigatório** (Vercel Pro + Neon Launch + AWS + Inngest gratuito + monitoramento gratuito) | **US$ 27 a 46** |
| Com editor de Word no navegador (OnlyOffice) | + US$ 24 a 44 |
| Com IA externa no "Pergunte ao sistema" | + US$ 1 a 45 (depende do modelo e do uso) |
| **Tudo ligado** | **cerca de US$ 50 a 135** |

Contas novas na AWS recebem até US$ 200 em créditos da franquia gratuita
(válidos por até 12 meses), o que tende a zerar a parte da AWS no começo
([fonte](https://aws.amazon.com/ses/pricing/)).

**Obrigatório × opcional para o piloto:**

| Obrigatório (antes de dados reais) | Opcional (pode ficar para depois) |
|---|---|
| Aplicação na Vercel **Pro** (o plano gratuito proíbe uso comercial) | Editor de Word no navegador (OnlyOffice) |
| Banco Neon em São Paulo com restauração de pelo menos 7 dias | IA externa no "Pergunte ao sistema" |
| Arquivos no S3 São Paulo, privados, com versões | Login com Google e Microsoft |
| E-mail pelo SES São Paulo, domínio autenticado (SPF, DKIM, DMARC) | Monitoramento pago (o gratuito basta) |
| Cofre de chaves AWS KMS (**ainda falta programar**) | Domínio definitivo (ver 6.1) |
| Antivírus real (**ainda falta programar**) | |
| Inngest de produção (chaves próprias) | |
| Contrato de tratamento de dados com a BT, termos e política revisados | |
| Backup com teste de restauração feito e anotado | |
| Monitoramento de erros sem dados pessoais | |

**Atenção:** três itens obrigatórios **ainda exigem programação** antes
da publicação (seção 5.1): cofre KMS, antivírus real e e-mail com
usuário e senha (o SES exige; o módulo de e-mail atual não envia
credenciais).

---

## 2. Tabela de serviços

Analogia para ler a tabela: a aplicação é o **escritório**; o banco é o
**arquivo de fichas**; o S3 é o **depósito de pastas**; o KMS é o **cofre
da chave-mestra** (ninguém leva a chave para casa; o cofre só abre as
gavetas de cada cliente); o Inngest é a **agenda do office-boy**, que
lembra o que fazer depois; o antivírus é a **portaria** que revista cada
pacote antes de entrar.

### 2.1 Aplicação Next.js (Vercel)

| | |
|---|---|
| **O que faz** | Telas, API (`/api`), MCP e login; console e tenants na mesma aplicação (ADR-0011). |
| **Onde** | Vercel, funções em São Paulo (`gru1`), mesma região do banco. |
| **Gratuito × pago** | Hobby US$ 0; **Pro US$ 20/mês por pessoa com acesso de desenvolvedor**, com US$ 20 de crédito de uso incluído ([preços](https://vercel.com/pricing), [Hobby](https://vercel.com/docs/plans/hobby)). |
| **Limites do gratuito** | Os termos dizem que o Hobby é só para **uso pessoal ou não comercial** ([termos, seção 4](https://vercel.com/legal/terms)); o fato de o piloto não pagar não torna o uso não comercial. Logs de execução por só 1 hora; 4 h de CPU ativa por mês; ao estourar, o recurso para por até 30 dias; a Vercel pode remover projetos Hobby sem aviso. |
| **Pro** | Logs por 1 dia; envio de logs para fora (Drains); limite de gastos configurável; suporte por e-mail. |
| **Cuidados** | (1) **Corpo da requisição limitado a ~4,5 MB** nas funções (ADR-0012): o `next.config.ts` aceita até 11 MB nas server actions (anexos do cadastro até 10 MB, foto até 2 MB); na Vercel, anexos acima de ~4,5 MB vão falhar (ver 5.1). (2) Configurar o **limite de gastos** do Pro. (3) Variáveis secretas só no ambiente "Production" do projeto; previews nunca com dados reais (ADR-0007, regra 4). (4) Projetos separados para demonstração e produção. |

### 2.2 Banco PostgreSQL (Neon)

| | |
|---|---|
| **O que faz** | Guarda todos os registros (deals, pessoas, permissões, auditoria), isolados por tenant com RLS (ADR-0009). |
| **Onde** | Neon em **São Paulo** (`aws-sa-east-1`, disponível: [regiões](https://neon.com/docs/introduction/regions)); Postgres 17, igual ao `docker-compose.yml`. |
| **Gratuito × pago** | Free US$ 0: 100 CU-hora e 1 GB por projeto. **Launch: sem mínimo mensal; US$ 0,106 por CU-hora e US$ 0,35 por GB-mês** ([preços](https://neon.com/pricing)). |
| **Estimativa do piloto** | Banco pequeno (até 2 GB) e máquina mínima (0,25 CU) que dorme quando ninguém usa: cerca de **US$ 5 a 20/mês** (ligada só no horário comercial ≈ US$ 6; ligada o mês todo ≈ US$ 19 + armazenamento). Estimativa nossa, não do Neon. |
| **Limites do gratuito** | Volta no tempo (restauração) de só **6 horas**; banco dorme após 5 minutos e não dá para desligar isso. Insuficiente para dados reais. |
| **Launch** | Restauração para qualquer momento dos **últimos 7 dias** (Scale: 30 dias). |
| **Cuidados** | (1) A integração da Vercel cria a variável de conexão com o **usuário dono** do banco; trocar `DATABASE_URL` pelo usuário da aplicação (`mna_app_login`, sem privilégio de contornar o RLS). (2) Criar esse usuário por SQL (`NOBYPASSRLS`), não pelo painel: usuários criados pelo painel do Neon recebem privilégios amplos (a confirmar na documentação do Neon). (3) Desligar a criação automática de branch por preview no projeto de produção (os branches copiam dados reais; ADR-0007). (4) A URL do dono (`DATABASE_URL_MIGRACAO`) **não** fica na Vercel: só é usada para rodar migrações. |

**Busca por assunto (ADR-0031):**

| | |
|---|---|
| **pgvector** | A migração 0087 executa `CREATE EXTENSION IF NOT EXISTS vector`. O Neon traz a extensão nativa (precisa de versão 0.8 ou superior por causa da varredura iterativa do índice, `hnsw.iterative_scan`); conferir a versão no projeto de produção antes de migrar. Local: imagem `pgvector/pgvector:pg17` no Docker (mesmo Postgres 17; ao trocar a imagem, rodar `REINDEX DATABASE` por causa da mudança de biblioteca de ordenação). |
| **Modelo** | `multilingual-e5-base` quantizado desde 2026-12-08 (~280 MB em disco, ~600 MB a 1 GB de memória quando carregado), executado pelo Transformers.js (ONNX, CPU). Calcula vetores em segundo plano (uma versão por vez) e a pergunta no momento da busca (primeira busca depois de subir o servidor demora mais: carrega o modelo). |
| **Cache do modelo** | Pasta indicada por `MODELOS_CACHE` (padrão `.cache/modelos`, fora do git). O modelo é baixado do Hugging Face na primeira vez (revisão fixada no código). Na Vercel o disco é só de leitura (exceto `/tmp`, que some): **baixar o modelo na etapa de publicação (build) para dentro da função** ou, mais simples, rodar o cálculo e a busca por assunto no servidor próprio. A confirmar no deploy; sem o modelo disponível, a busca por palavra continua funcionando e a por assunto devolve erro. |
| **Custo** | Sem custo por busca nem fornecedor novo; consumo de CPU e memória no servidor (funções da Vercel de 1 GB bastam; o cálculo pesado fica no Inngest). Armazenamento: cerca de 1,5 KB de vetor + texto do trecho por ~650 caracteres. |

### 2.3 Armazenamento de arquivos (AWS S3 São Paulo)

| | |
|---|---|
| **O que faz** | Guarda documentos do data room, anexos (criptografados), logos, fotos. Download só por link temporário, após permissão e auditoria (ADR-0012). |
| **Onde** | AWS S3, `sa-east-1`. |
| **Preço** | Armazenamento padrão em São Paulo cerca de **US$ 0,0405 por GB-mês** (a confirmar: valor de terceiros, a página oficial não mostrou a tabela regional; [AWS](https://aws.amazon.com/s3/pricing/), [Upstash](https://upstash.com/blog/aws-s3-pricing-explained-2026)). Saída para a internet: primeiros 100 GB/mês grátis somados em todas as regiões; acima disso, preço de São Paulo a confirmar. |
| **Estimativa do piloto** | 10 a 50 GB: **US$ 0,40 a 2/mês**. |
| **Gratuito** | Não há plano gratuito permanente; créditos de conta nova. |
| **Cuidados** | (1) **Bloquear acesso público** no bucket de documentos; logos em área separada de leitura pública (ADR-0012, regra 5). (2) **Versionamento** ligado e regra de ciclo de vida apagando versões antigas após um prazo (ex.: 90 dias). (3) Criptografia em repouso (padrão SSE-S3). (4) **CORS** do bucket liberando só `https://*.mna.rgruber.com.br` (o `pnpm arquivos:preparar` faz isso só no local). (5) Usuário técnico (IAM) só com permissão nesse bucket. (6) `S3_FORCE_PATH_STYLE=false` na AWS. |

### 2.4 E-mail (Amazon SES São Paulo)

| | |
|---|---|
| **O que faz** | Convites, link mágico, recuperação de senha, avisos (ADR-0014). |
| **Onde** | Amazon SES em `sa-east-1`, mesma conta AWS. Remetente `nao-responda@notificacoes.rgruber.com.br`. |
| **Preço** | **US$ 0,10 por 1.000 e-mails**, sem mínimo; US$ 0,12 por GB de anexo ([preços](https://aws.amazon.com/ses/pricing/)). Piloto: centavos por mês. |
| **Alternativa registrada** | Resend: gratuito até 3.000/mês (100 por dia); Pro US$ 20/mês para 50.000 ([preços](https://resend.com/pricing)); dados nos EUA. |
| **Limites** | Conta nova fica no **modo de teste** (só envia para endereços verificados): pedir a saída à AWS com antecedência (costuma levar cerca de 1 dia útil; a confirmar). |
| **Cuidados** | (1) **O módulo atual (`src/server/email/enviar.ts`) usa SMTP sem usuário/senha e sem TLS**; o SES exige ambos: falta programar (5.1). (2) SPF, DKIM e DMARC antes do primeiro envio. (3) Tratar rejeições e reclamações (ADR-0014, regra 9). (4) Nada sensível no corpo. |

### 2.5 Tarefas em segundo plano (Inngest)

| | |
|---|---|
| **O que faz** | Envio de e-mails com novas tentativas, verificação antivírus, agendamentos (ADR-0015). Só recebe **identificadores**, nunca dados pessoais. |
| **Onde** | Inngest Cloud (EUA), integrado à Vercel. |
| **Gratuito × pago** | **Free US$ 0: 50 mil execuções/mês**, 5 passos simultâneos, histórico de 24 h. Pro a partir de US$ 99/mês ([preços](https://www.inngest.com/pricing)). |
| **Limites do gratuito** | Histórico de falhas por só 24 h (olhar o painel todo dia útil, ou receber alerta); se o uso comercial é permitido no Free: **a confirmar** nos termos. Para o piloto, o volume cabe com folga. |
| **Cuidados** | Em produção, desligar o modo de desenvolvimento (`INNGEST_DEV` vazio) e deixar vazios `INNGEST_BASE_URL` e `INNGEST_SERVE_ORIGIN`. O SDK precisa de duas variáveis que **não estão no `.env.example`**: `INNGEST_EVENT_KEY` e `INNGEST_SIGNING_KEY` (a integração da Vercel com o Inngest as cria). |

### 2.6 Antivírus dos uploads (AWS GuardDuty)

| | |
|---|---|
| **O que faz** | Verifica cada arquivo enviado; nada é baixado antes de "Disponível" (ADR-0016). |
| **Onde** | GuardDuty Malware Protection para S3, `sa-east-1`. |
| **Preço** | Em N. Virginia: **US$ 0,09 por GB verificado + US$ 0,215 por 1.000 arquivos**; franquia mensal de 1.000 arquivos e 1 GB ([preços](https://aws.amazon.com/guardduty/pricing/)). Preço de São Paulo: a confirmar. Piloto: **US$ 0 a 2/mês**. |
| **Situação no código** | **Só existe o verificador simulado** (`src/server/services/antivirus.ts`): aprova tudo, exceto o arquivo de teste EICAR. Falta programar (5.1). |
| **Cuidado importante** | Os **anexos do cadastro são criptografados antes de ir para o S3**; o GuardDuty, que lê o S3, não enxerga o conteúdo deles. Para esses anexos é preciso verificar no servidor antes de criptografar (ver pendência 6.3). |

### 2.7 Chaves de criptografia (AWS KMS)

| | |
|---|---|
| **O que faz** | Guarda a chave-mestra que tranca a chave de cada tenant; CPF, RG, dados de cônjuge, salário e anexos do cadastro dependem dela (ADR-0007, ADR-0017). |
| **Onde** | AWS KMS, `sa-east-1`. |
| **Preço** | **US$ 1 por chave por mês**; rotação automática acrescenta US$ 1/mês na 1ª e na 2ª rotação; **20 mil chamadas/mês grátis**, depois US$ 0,03 por 10 mil ([preços](https://aws.amazon.com/kms/pricing/)). Piloto: **US$ 1 a 3/mês** (o cache em memória reduz chamadas). |
| **Situação no código** | O esquema de envelope com chave por tenant já funciona; **o "cofre" KMS não está programado** (hoje a chave-mestra vem de `CRIPTO_CHAVE_MESTRA`). Ver `pendencias.md` e 5.1. |
| **Cuidados** | (1) Só o papel de execução da aplicação pode usar a chave. (2) Período de espera máximo (30 dias) para exclusão da chave. (3) CloudTrail registra cada uso (eventos de gestão: gratuitos na primeira trilha). (4) **Perder a chave = perder os dados criptografados.** (5) Nunca reaproveitar chaves da demonstração. |

### 2.8 Editor de Word no navegador (OnlyOffice) — opcional

| | |
|---|---|
| **O que faz** | Edita DOCX dentro do sistema; salvar cria nova versão no data room (ADR-0026). |
| **Onde** | Servidor próprio em São Paulo. Sugestão de menor custo: **AWS Lightsail**. |
| **Preço** | Lightsail Linux: **2 GB US$ 12, 4 GB US$ 24, 8 GB US$ 44 por mês**; em São Paulo a franquia de tráfego é a metade; preço regional a confirmar ([preços](https://aws.amazon.com/lightsail/pricing/)). O ADR estima cerca de 4 GB de memória. |
| **Licença** | Edição Community gratuita, historicamente limitada a **20 conexões simultâneas** (há notícia de que a versão 9.4 removeu o limite; a confirmar). Pagas: Home US$ 149/ano por servidor (10 usuários); Enterprise a partir de US$ 33 por conexão/ano, mínimo de 50 ([preços](https://www.onlyoffice.com/docs-enterprise-prices.aspx)). Para o piloto, a Community basta. |
| **Cuidados** | Servidor a mais para atualizar (segurança do sistema operacional e da imagem); HTTPS obrigatório; `EDITOR_DOCX_SEGREDO` novo, longo; firewall aceitando só HTTPS. **Sem as variáveis, a edição some sozinha**, sem quebrar nada: baixar, editar no Word e subir nova versão continua funcionando. |

### 2.9 Domínio, DNS e HTTPS

| | |
|---|---|
| **O que faz** | Endereços `admin.` e `bt.`; HTTPS (cadeado). |
| **Onde** | DNS de `rgruber.com.br` no Registro.br (já existe, sem coringa); HTTPS emitido automaticamente pela Vercel, sem custo. |
| **Preço** | US$ 0 a mais (domínio já pago). Domínio novo `.com.br`: cerca de R$ 40/ano no Registro.br (a confirmar). |
| **Cuidados** | Sem coringa, **cada tenant exige um registro DNS manual**. Passkeys ficam presas ao domínio: trocar de domínio depois obriga todos a recadastrá-las (pendência 6.1). |

### 2.10 Backups

| | |
|---|---|
| **O que faz** | Permite voltar atrás após erro, exclusão ou ataque. |
| **Onde** | Banco: restauração do Neon (Launch: 7 dias). Arquivos: versionamento do S3. Chaves: o KMS não exporta a chave-mestra (proteção vem do período de espera). |
| **Preço** | Incluído nos itens acima (o histórico do Neon conta como armazenamento). |
| **Cuidados** | (1) 7 dias pode ser pouco: recomenda-se também uma **cópia mensal do banco** (`pg_dump`) guardada no S3 São Paulo, criptografada (não existe script ainda). (2) O `pnpm backup:gerar` é **só do ambiente local**; não usar com dados de produção. (3) **Teste de restauração** antes de pôr dados reais, anotado com data e tempo gasto. |

### 2.11 Monitoramento de erros e logs

| | |
|---|---|
| **O que faz** | Avisa quando algo quebra; guarda eventos de segurança (ASVS V16). |
| **Onde** | Logs da Vercel (Pro: 1 dia) + serviço de erros. Opção: **Sentry Developer, gratuito**: 5 mil erros/mês, 1 usuário, 30 dias; Team US$ 26–29/mês ([preços](https://sentry.io/pricing/)). Aviso de "site fora do ar": serviços gratuitos de verificação de disponibilidade (ex.: UptimeRobot, Better Stack; planos a confirmar). |
| **Situação no código** | **Não há serviço de erros integrado.** A auditoria de negócio fica no próprio banco (não depende disso). |
| **Cuidados** | Dados do Sentry ficam nos EUA ou na UE: filtrar dados pessoais antes do envio (ADR-0007, regra 3) e listá-lo como suboperador no contrato. Logs da Vercel duram 1 dia: incidentes precisam ser percebidos rápido. |

### 2.12 IA externa (Anthropic) — opcional

| | |
|---|---|
| **O que faz** | "Pergunte ao sistema" com IA, só com dados não pessoais e apelidos; ligada por tenant, desligada por padrão (ADR-0023). Sem chave, responde o motor local. |
| **Onde** | API da Anthropic (fora do Brasil). |
| **Preço** | Sem plano gratuito; compra mínima de US$ 5 em créditos. Por milhão de tokens: **Opus 5.5 US$ 4 entrada / US$ 20 saída** (padrão do `IA_MODELO`); Sonnet 5.5 US$ 2 / US$ 10; Haiku 5.5 US$ 0,10 / US$ 0,50 ([preços](https://platform.claude.com/docs/en/about-claude/pricing)). |
| **Estimativa do piloto** | Estimativa nossa (até 5 rodadas por pergunta, ~10–20 mil tokens): Opus ≈ US$ 0,05–0,15 por pergunta; 10 perguntas por dia útil ≈ US$ 10–35/mês; com Haiku, menos de US$ 2/mês. `IA_LIMITE_DIARIO` segura o teto. |
| **Cuidados** | Antes de ligar para a BT: contrato de tratamento com o provedor (sem treino, retenção definida) e aviso ao escritório (ADR-0023, regra 13). |

---

## 3. Requisitos de segurança antes de dados reais

Checklist ligado ao ADR-0006 (ASVS 5.0 nível 2 + NIST 800-63B + LGPD) e ao
`docs/seguranca/asvs-checklist.md`. **Nenhum dado real entra antes de todos
os itens "Obrigatório" marcados.**

### 3.1 Jurídico e LGPD

- [ ] **Contrato com a BT para o piloto** (mesmo sem pagamento), com
      cláusulas de tratamento de dados: BT é **controladora**, RGRUBER é
      **operadora**; finalidade, instruções, sigilo, prazo, devolução e
      eliminação ao fim do piloto; lista de **suboperadores** (Vercel,
      Neon, AWS, Inngest, serviço de erros, e, se ligados, Anthropic,
      Google e Microsoft) com país de cada um. Obrigatório.
- [ ] **Transferência internacional** (LGPD, art. 33): Vercel, Inngest e
      o serviço de erros são empresas dos EUA, mesmo com dados guardados
      em São Paulo; usar as cláusulas-padrão da ANPD (Resolução CD/ANPD
      nº 19/2024) ou outra base, a definir pelo jurídico. Obrigatório.
- [ ] **Termos de uso e política de privacidade** revisados pelo
      jurídico e publicados (link na tela de entrada). Obrigatório.
- [ ] **Base legal** dos dados de funcionários das empresas-alvo
      (hoje "contrato, a validar"; `pendencias.md`). Obrigatório.
- [ ] **Inventário** de dados pessoais atualizado
      (`docs/projeto/dados-pessoais.md`), servindo de registro das
      operações (art. 37). Obrigatório.
- [ ] **Encarregado (DPO)** da RGRUBER definido e contato publicado na
      política. Obrigatório.
- [ ] **Plano de resposta a incidentes** escrito (1–2 páginas): quem
      avisa quem, como isolar (revogar chaves, suspender tenant, trocar
      segredos), registro do incidente e **comunicação à BT, à ANPD e aos
      titulares** quando houver risco relevante (art. 48; prazo de 3 dias
      úteis na Resolução CD/ANPD nº 15/2024; confirmar com o jurídico).
      Obrigatório.

### 3.2 Criptografia e chaves

- [ ] Dados sensíveis criptografados por campo e anexos do cadastro
      criptografados (já programado; ADR-0007 e 0017).
- [ ] **Chave-mestra no AWS KMS** São Paulo (falta programar) **ou**
      decisão explícita registrada de usar temporariamente a configuração
      secreta da Vercel (pendência 6.2). Obrigatório.
- [ ] `BETTER_AUTH_SECRET`, `CRIPTO_CHAVE_INDICE`,
      `EDITOR_DOCX_SEGREDO` **novos para produção**, nunca os da
      demonstração ou do local. Obrigatório.
- [ ] **Chaves fora do repositório**: só nas variáveis do ambiente
      Production da Vercel e no gerenciador de senhas do responsável;
      varredura de segredos (hook) ativa. Obrigatório.
- [ ] HTTPS em tudo (automático na Vercel); conferir se a resposta traz
      `Strict-Transport-Security`; hoje o `next.config.ts` só define
      `Referrer-Policy` (avaliar também `Content-Security-Policy`,
      ASVS V3.4). Obrigatório conferir.
- [ ] Banco e S3 com criptografia em repouso (padrão nos dois).

### 3.3 Acesso e autenticação

- [ ] **2FA obrigatório para administradores**: console sempre;
      administradores do tenant sempre (já programado). Conferir com o
      primeiro administrador antes de convidar o escritório. Obrigatório.
- [ ] Contas da RGRUBER nos provedores (Vercel, Neon, AWS, Inngest,
      Registro.br, GitHub, Google Cloud, Entra) com **2FA** ligado; conta
      raiz da AWS sem chaves de acesso e usada só para emergência.
      Obrigatório.
- [ ] `DEV_ENTRAR_SO_COM_EMAIL=nao` (a aplicação recusa iniciar se
      estiver ligada). Obrigatório.
- [ ] `API_DOCS_ENABLED=false` (documentação da API fechada).
- [ ] Usuário do banco da aplicação **sem** privilégio de contornar o
      RLS. Obrigatório.

### 3.4 Logs, auditoria e monitoramento

- [ ] **Logs sem dados pessoais** (ADR-0007, regra 3): conferir uma
      amostra dos logs da Vercel após o teste final. Obrigatório.
- [ ] Serviço de erros com filtro de dados pessoais (ou nenhum serviço
      externo e só os logs da Vercel, aceitando 1 dia de retenção).
- [ ] Alerta de "site fora do ar" e de falhas do Inngest para o
      responsável.
- [ ] Limite de gastos configurado na Vercel e alerta de orçamento na
      AWS (Budgets).

### 3.5 Backup e região dos dados

- [ ] Banco (Neon) e arquivos (S3) em **São Paulo**; funções da Vercel em
      `gru1`. Obrigatório.
- [ ] Restauração do Neon de 7 dias (Launch) e versionamento do S3
      ligados. Obrigatório.
- [ ] **Teste de restauração** feito (restaurar o banco num branch,
      abrir o sistema contra ele, conferir um registro criptografado e um
      arquivo) e anotado. Obrigatório.
- [ ] Antivírus real funcionando (EICAR bloqueado em produção).
      Obrigatório.
- [ ] Revisão de segurança (`/security-review`) e checklist ASVS
      revisado antes da publicação (ADR-0006, "Confirmação").

---

## 4. Passo a passo de publicação (na ordem)

Convenções: "variáveis" citam só os **nomes** do `.env.example`; os
valores ficam na Vercel (ambiente Production) e no gerenciador de senhas.
Nunca colar segredos em conversas, e-mails ou no repositório.

### Etapa 0 — Antes de tudo (decisões e código)

1. Decidir as pendências da seção 6 (sobretudo domínio, KMS e antivírus).
2. Programar o que falta (seção 5.1), com testes, e rodar
   `pnpm verificar` e `pnpm test:e2e`.
3. Encaminhar o contrato, os termos e a política ao jurídico (demoram
   mais que a parte técnica; começar já).

### Etapa 1 — Contas (todas com 2FA)

1. **AWS**: criar conta; ativar 2FA na raiz; criar um usuário
   administrador (IAM Identity Center) para o dia a dia; criar alerta de
   orçamento (ex.: US$ 20/mês).
2. **Neon**: criar conta (ou pelo Marketplace da Vercel, ADR-0003).
3. **Vercel**: assinar o **Pro** (o time que vai hospedar a produção).
4. **Inngest**: criar conta (Free), de preferência pela integração da
   Vercel.
5. Opcionais: Sentry (Developer), Anthropic (créditos), Google Cloud e
   Microsoft Entra (login social).

### Etapa 2 — AWS em São Paulo (`sa-east-1`)

1. **S3**: criar o bucket de documentos (privado, bloqueio de acesso
   público, versionamento, criptografia padrão, ciclo de vida para
   versões antigas, CORS só para `https://*.mna.rgruber.com.br`) e a
   área pública separada para logos, conforme o código atual.
2. **IAM**: usuário técnico com permissão só nesse bucket (e no KMS e
   SES, quando programados). Variáveis: `S3_ENDPOINT` (endereço do S3 de
   São Paulo), `S3_REGION` (`sa-east-1`), `S3_BUCKET`, `S3_ACCESS_KEY`,
   `S3_SECRET_KEY`, `S3_FORCE_PATH_STYLE` (`false`).
3. **KMS**: criar a chave simétrica com rotação automática e uso
   permitido só ao papel da aplicação (variável a criar com o código; até
   lá, `CRIPTO_CHAVE_MESTRA` e `CRIPTO_CHAVE_INDICE` novas, geradas com
   `pnpm cripto:gerar-chaves` num `.env` separado e apagado depois).
4. **SES**: verificar o domínio `notificacoes.rgruber.com.br` (DKIM),
   configurar o MAIL FROM, **pedir saída do modo de teste**, criar as
   credenciais SMTP. Variáveis: `SMTP_HOST`, `SMTP_PORT`,
   `EMAIL_REMETENTE` (+ usuário e senha SMTP, a criar com o código).
5. **GuardDuty**: ligar o Malware Protection no bucket (quando o
   verificador real estiver programado).
6. **CloudTrail**: confirmar a trilha de eventos de gestão (registra uso
   do KMS).

### Etapa 3 — Banco (Neon, São Paulo)

1. Criar o projeto em **AWS São Paulo**, Postgres 17, plano **Launch**;
   desligar branch automático por preview.
2. Pelo SQL do Neon, com o dono, criar os papéis `mna_app` e
   `mna_app_login` (`NOSUPERUSER NOBYPASSRLS`), como faz o
   `scripts/db-preparar-local.mjs` (que é só local e também cria um banco
   de testes que **não** deve existir em produção).
3. Rodar as migrações **do seu computador**, apontando
   `DATABASE_URL_MIGRACAO` para a URL do dono do Neon num arquivo de
   ambiente separado e temporário (`pnpm db:migrar`), e apagar o arquivo
   depois. A URL do dono não vai para a Vercel.
4. Variáveis da aplicação: `DATABASE_URL` (usuário `mna_app_login`,
   conexão com pooling e SSL). `APP_DB_PASSWORD` só serve para criar o
   usuário; não vai para a Vercel. `DATABASE_URL_TESTE`,
   `DATABASE_URL_MIGRACAO_TESTE`, `POSTGRES_*` e `BACKUP_SENHA` não se
   aplicam à produção.

### Etapa 4 — Aplicação na Vercel

1. Criar o projeto **de produção** a partir do repositório do GitHub
   (separado do da demonstração), região das funções `gru1`.
2. Variáveis (ambiente Production):
   * Endereços: `APP_DOMINIO` (`mna.rgruber.com.br` ou o definitivo),
     `APP_PROTOCOLO` (`https`).
   * Produto: `PRODUCT_NAME`.
   * Autenticação: `BETTER_AUTH_SECRET` (novo).
   * Segurança: `DEV_ENTRAR_SO_COM_EMAIL` (`nao`), `DEV_EMAIL_PADRAO`
     (vazio), `API_DOCS_ENABLED` (`false`).
   * Funcionalidades: `FUNCIONALIDADES` (vazio desliga o que é simulado;
     ver 5.2).
   * Banco: `DATABASE_URL`.
   * Arquivos: `S3_*` (etapa 2).
   * E-mail: `SMTP_HOST`, `SMTP_PORT`, `EMAIL_REMETENTE`.
   * Chaves: `CRIPTO_CHAVE_MESTRA` (até existir o KMS) e
     `CRIPTO_CHAVE_INDICE`.
   * Tarefas: `INNGEST_DEV`, `INNGEST_BASE_URL`, `INNGEST_SERVE_ORIGIN`
     **vazios**; `INNGEST_EVENT_KEY` e `INNGEST_SIGNING_KEY` (não estão
     no `.env.example`; vêm da integração do Inngest).
   * Opcionais: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
     `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`,
     `MICROSOFT_TENANT_ID`; `ANTHROPIC_API_KEY`, `IA_MODELO`,
     `IA_LIMITE_DIARIO`; `EDITOR_DOCX_URL`, `EDITOR_DOCX_SEGREDO`,
     `EDITOR_DOCX_APLICACAO`, `EDITOR_DOCX_URL_INTERNA`.
3. Publicar. Se a aplicação recusar iniciar, ler o motivo no log (ela se
   recusa de propósito com funcionalidade simulada ou entrada de
   desenvolvimento ligada).
4. Ligar o Inngest à aplicação (endereço `/api/inngest`) e conferir no
   painel do Inngest que as funções apareceram.
5. Configurar limite de gastos do Pro.

### Etapa 5 — DNS (Registro.br, zona `rgruber.com.br`)

1. Acrescentar os domínios `admin.mna.rgruber.com.br` e
   `bt.mna.rgruber.com.br` ao projeto na Vercel; ela mostra o registro a
   criar (em geral um **CNAME** para o endereço indicado pela Vercel).
2. No Registro.br: CNAME `admin.mna` e CNAME `bt.mna` com o valor
   indicado. (Se `mna.rgruber.com.br` hoje aponta para a demonstração,
   ver pendência 6.1.)
3. E-mail (`notificacoes.rgruber.com.br`): os 3 CNAMEs de DKIM do SES; MX
   e TXT (SPF) do MAIL FROM; e **DMARC** em `_dmarc.rgruber.com.br`
   começando em `p=none` (pendência já listada).
4. Esperar o HTTPS ficar ativo na Vercel (automático).

### Etapa 6 — Primeiro administrador do console

1. Rodar, do seu computador, com o arquivo de ambiente temporário de
   produção: `pnpm console:convidar-admin <e-mail> "<Nome>"` (o script
   lê `.env`; usar um arquivo separado só para isso e apagá-lo depois).
2. Abrir o e-mail, criar a senha e **configurar o 2FA** (passkey ou
   aplicativo autenticador) em `https://admin.mna.rgruber.com.br`.
3. Guardar os códigos de recuperação no gerenciador de senhas.

### Etapa 7 — Criar o tenant BT

1. No console: criar o tenant com slug `bt` (função `criarTenant`).
2. Rodar `pnpm tenants:completar-padrao` (cadastros padrão), da mesma
   forma da etapa 6.
3. Cadastrar pelo console o(s) primeiro(s) administrador(es) da BT (2FA
   obrigatório para eles).
4. Se o login social estiver ligado: acrescentar
   `https://bt.mna.rgruber.com.br/api/auth/callback/google` e
   `.../callback/microsoft` nos provedores.
5. Ajustar identidade visual da BT (logo e cores) e, se for usar,
   ligar a IA nas Configurações do tenant (só depois do contrato com o
   provedor).

### Etapa 8 — Teste final (com dados fictícios, antes dos reais)

- [ ] `admin.` abre o console; `bt.` abre o tenant; rota do console no
      endereço `bt.` dá 404.
- [ ] Convite chega pela caixa real (SES), sem cair no spam; link mágico
      e "esqueci minha senha" funcionam.
- [ ] 2FA exigido do administrador; sessão expira por inatividade.
- [ ] Upload e download de documento; arquivo **EICAR fica bloqueado**;
      arquivo de ~5 MB e de ~10 MB (anexo do cadastro) funcionam ou o
      limite está claro na tela.
- [ ] Cadastro com CPF: no banco, o campo aparece **criptografado**.
- [ ] Tarefa em segundo plano aparece no painel do Inngest só com
      identificadores.
- [ ] Logs da Vercel sem e-mail, CPF ou nome.
- [ ] **Restauração do banco** testada (seção 3.5).
- [ ] Apagar os dados fictícios do teste antes de liberar à BT.

---

## 5. Limitações e riscos conhecidos do piloto

### 5.1 O que ainda precisa ser programado antes de dados reais

| Item | Situação hoje | Por que bloqueia |
|---|---|---|
| **Cofre AWS KMS** | Só o cofre local (chave-mestra em variável) | ADR-0017: na produção ninguém pode ver a chave; na Vercel, quem administra o projeto veria. |
| **Antivírus real** | Só o simulado (aprova tudo menos EICAR) | ADR-0016: arquivo infectado chegaria a todos os participantes. |
| **E-mail com credenciais e TLS** | `enviar.ts` usa SMTP sem usuário/senha e `secure: false` | SES não aceita envio sem autenticação; nenhum convite sairia. |
| **Arquivos acima de ~4,5 MB por server action** | Limite configurado em 11 MB | A Vercel corta o corpo da requisição em ~4,5 MB; anexos do cadastro e fotos maiores falham. |
| **Variáveis do Inngest de produção** | Ausentes do `.env.example` | Documentar `INNGEST_EVENT_KEY` e `INNGEST_SIGNING_KEY`. |
| **Serviço de erros** | Nenhum integrado | Sem aviso de falhas; logs da Vercel duram 1 dia. |
| **Foto da conta na anonimização** | Pendente (`pendencias.md`) | Direito de exclusão (LGPD) incompleto para a foto. |
| **Cópia mensal do banco** | Sem script | Restauração do Neon cobre só 7 dias. |

### 5.2 Funcionalidades simuladas (`src/config/funcionalidades.ts`)

Em produção, o que não é real fica **desligado** (some das telas), e a
aplicação **recusa iniciar** se alguma for configurada como simulada.

| Funcionalidade | Em produção |
|---|---|
| Diagrama navegável das etapas (item 10) | Desligada (não é real) |
| Limpeza da auditoria com exportação (item 21) | Desligada (não é real) |
| Tarefas automáticas e gatilhos (itens 28–29) | Desligada (não é real) |
| Exportação completa do negócio em PDF (item 22) | Desligada em todos os ambientes (versão futura) |
| Login Google e Microsoft (item 3) | Real, mas **só aparece com as variáveis** de cada provedor |
| Templates, valuation, e-book, "Pergunte ao sistema" | Reais |
| Entrada só com e-mail (desenvolvimento) | Proibida (recusa iniciar) |

Avisar a BT de que essas três funcionalidades não aparecem no piloto,
embora apareçam na demonstração.

### 5.3 Limites dos planos e serviços

* **Inngest Free:** histórico de falhas por 24 h; 5 passos simultâneos;
  uso comercial no Free a confirmar.
* **Neon Launch:** banco pode dormir (primeiro acesso após pausa demora
  um pouco mais); restauração de só 7 dias.
* **Vercel Pro:** logs de 1 dia; corpo de requisição ~4,5 MB.
* **SES:** modo de teste até a AWS liberar.
* **OnlyOffice:** exige servidor próprio (~4 GB), atualizações de
  segurança por nossa conta; edição Community com limite de conexões
  simultâneas (20, a confirmar se ainda vale).
* **DNS sem coringa:** cada novo tenant exige registro manual no
  Registro.br e novos endereços de retorno no Google e na Microsoft.
* **Resumos automáticos:** em produção continuam locais, sem IA, até a
  decisão pendente.
* **Uma só pessoa operando** (o responsável): depender de uma pessoa para
  chaves, contas e incidentes é risco; guardar acessos de emergência no
  gerenciador de senhas com instruções.

### 5.4 Riscos de dados

* **Dados fora do Brasil:** Inngest (só identificadores), serviço de
  erros (se usado), Anthropic (se ligada; só dados não pessoais e
  apelidos), Google/Microsoft (login). Constar no contrato.
* **Execução de scripts com credenciais de produção no computador
  local** (migrações, convite do admin, cadastros padrão): usar arquivo
  temporário, apagar depois, nunca commitar.
* **Mistura com a demonstração:** projetos, bancos, buckets e chaves
  totalmente separados; a demonstração continua só com dados fictícios.

---

## 6. Pendências que dependem do responsável

Cada uma com alternativas e recomendação. Ao decidir, registrar como ADR
(adendo) ou decisão menor.

### 6.1 Domínio do piloto

* (A) Usar `mna.rgruber.com.br` como produção agora; a demonstração passa
  para outro endereço (ex.: `demo-mna.rgruber.com.br`). Rápido; mas se o
  nome comercial vier depois, os usuários da BT recadastram passkeys e o
  remetente de e-mail muda.
* (B) Registrar já o domínio definitivo e publicar nele. Evita a troca;
  depende da pesquisa de nome e marca (INPI).
* **Recomendação:** (A) se o nome comercial não sair em ~2 semanas: o
  piloto tem poucos usuários e a troca é tolerável; reservar
  `mna.rgruber.com.br` para a produção e mover a demonstração.

### 6.2 Chave-mestra no piloto

* (A) Programar o cofre KMS antes do piloto (~US$ 1–3/mês).
* (B) Piloto temporário com a chave-mestra na configuração secreta da
  Vercel, migrando para o KMS depois (exige recriptografar as chaves dos
  tenants).
* **Recomendação:** (A). O custo é irrisório, o esquema de envelope já
  existe e o ADR-0017 exige o KMS para dados reais.

### 6.3 Antivírus dos anexos criptografados

* (A) GuardDuty para documentos + verificação no servidor (área de
  quarentena temporária no S3, verificada pelo GuardDuty, antes de
  criptografar) para os anexos do cadastro.
* (B) GuardDuty para documentos + ClamAV num servidor próprio para os
  anexos (mais um servidor).
* (C) Só GuardDuty, aceitando que anexos criptografados fiquem sem
  verificação no piloto.
* **Recomendação:** (A): uma só ferramenta, sem servidor a mais, custo
  de centavos.

### 6.4 Contrato e documentos jurídicos do piloto gratuito

* Quem redige (jurídico da RGRUBER ou o próprio escritório BT, que é de
  advocacia) e se o piloto terá termo próprio com prazo e eliminação ao
  final.
* **Recomendação:** propor à BT um **termo de piloto com acordo de
  tratamento de dados anexo**, revisado pelo jurídico da RGRUBER e
  validado pela BT; começar agora, pois é o caminho mais longo.

### 6.5 Editor de Word (OnlyOffice) no piloto

* (A) Não subir no piloto (US$ 0): baixar, editar e subir nova versão.
* (B) Lightsail 4 GB em São Paulo (~US$ 24/mês + manutenção).
* **Recomendação:** (A); ligar depois se a BT pedir.

### 6.6 IA externa no piloto

* (A) Deixar desligada (sem custo; motor local responde).
* (B) Ligar com `IA_MODELO` mais barato (Haiku 5.5 ou Sonnet 5.5) e
  limite diário baixo, após contrato com a Anthropic e aviso à BT.
* **Recomendação:** (A) no início; (B) depois de o piloto estabilizar.

### 6.7 Monitoramento de erros

* (A) Sentry Developer gratuito com filtro de dados pessoais (dados nos
  EUA/UE; suboperador no contrato).
* (B) Só logs da Vercel + verificação de disponibilidade gratuita.
* **Recomendação:** (A), pela visibilidade de falhas; exige integração no
  código.

### 6.8 Login com Google e Microsoft

* Ligar no piloto (gratuito, já programado) ou depois.
* **Recomendação:** ligar só se a BT usar Google Workspace ou Microsoft
  365; caso contrário, deixar sem as variáveis (o botão some).

### 6.9 Resumos automáticos

* Manter locais, sem IA (já existentes), ou adotar IA.
* **Recomendação:** locais, sem IA, no piloto (nada sai do servidor).

---

## Fontes de preços (consultadas em 2026-12-01)

* Vercel: <https://vercel.com/pricing>, <https://vercel.com/docs/plans/hobby>, <https://vercel.com/legal/terms>
* Neon: <https://neon.com/pricing>, <https://neon.com/docs/introduction/regions>
* Inngest: <https://www.inngest.com/pricing>
* AWS S3: <https://aws.amazon.com/s3/pricing/> (tabela regional não lida; valor de São Paulo de <https://upstash.com/blog/aws-s3-pricing-explained-2026>, a confirmar)
* AWS SES: <https://aws.amazon.com/ses/pricing/>
* AWS KMS: <https://aws.amazon.com/kms/pricing/>
* AWS GuardDuty: <https://aws.amazon.com/guardduty/pricing/>
* AWS Lightsail: <https://aws.amazon.com/lightsail/pricing/>
* OnlyOffice: <https://www.onlyoffice.com/docs-enterprise-prices.aspx>
* Resend: <https://resend.com/pricing>
* Sentry: <https://sentry.io/pricing/>
* Anthropic: <https://platform.claude.com/docs/en/about-claude/pricing>
