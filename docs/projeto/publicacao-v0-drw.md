# Publicação da v0 (produção restrita, tenant DRW)

Roteiro **único** para colocar a v0 no ar (ADR-0034). Vale só para ela:
tenant DRW (`drw.mna.rgruber.com.br`), 3 pessoas do lado vendedor, dados
reais. O guia da produção futura e do piloto BT fica em
[producao.md](producao.md) e **não é usado agora**.

* **Termo da v0:** [juridico/termo-versao-restrita-v0.md](juridico/termo-versao-restrita-v0.md)
  (minuta; assinado pela DRW antes do passo 12).
* **Aceite dos termos de uso:** desligado na v0 (`TERMOS_DE_USO` vazio);
  ligar na versão cliente (backlog).
* **Roteiro de testes de 2026-12:** em espera; o teste da v0 é o passo 12.
* **Comandos de PowerShell** rodam no seu computador, na pasta `C:\dev\mna`;
  **comandos de terminal Linux** rodam na máquina da Oracle, por SSH.

## 1. Peças e custo

| Peça | Escolha | Região | Custo |
|---|---|---|---|
| Aplicação | Máquina gratuita da Oracle Cloud (contêineres + HTTPS automático) | São Paulo | US$ 0 |
| Banco | Neon gratuito + cópia diária criptografada no S3 | São Paulo | US$ 0 |
| Arquivos | AWS S3, privado, com versões | São Paulo | centavos |
| Antivírus | ClamAV na máquina | São Paulo | US$ 0 |
| Chaves | AWS KMS (envelope, chave por tenant) | São Paulo | ~US$ 1/mês |
| E-mail | Amazon SES por SMTP com usuário, senha e TLS | São Paulo | centavos |
| Tarefas | Inngest gratuito (só identificadores) | EUA | US$ 0 |
| Editor de Word | OnlyOffice, contêiner na mesma máquina | São Paulo | US$ 0 |
| IA externa (etapa 1) | Ligada no tenant DRW; só dados não pessoais e apelidos | EUA (Anthropic) | por uso |
| Login Google/Microsoft | Google Cloud (projeto "Login do sistema", modo Teste) e Microsoft Entra (diretório próprio da RGRUBER, conta Azure gratuita); ver abaixo | — | US$ 0 |

### Login com Google e Microsoft (configurado em 2026-12-22)

* **Google:** projeto "Login do sistema" no Google Cloud, cliente "Aplicativo
  da Web", em modo **Teste** (só os usuários de teste cadastrados entram, até
  100) até o sistema ter página inicial e política de privacidade públicas.
* **Microsoft:** aplicativo no diretório da RGRUBER (conta Azure gratuita de
  ricardo@rgruber.com.br; o Entra ID gratuito não vence com o fim do período
  de avaliação; recusar o upgrade para "Pay as you go"). Uma primeira versão
  criada no diretório da Quicksoft não é usada.
* **Segredo da Microsoft vence em 2028-12-21** (criado em 2026-12-22, 730
  dias; conferir a data exata em "Certificados e segredos"). Lembrete na
  agenda do responsável em 2028-11-21: criar segredo novo, trocar
  `MICROSOFT_CLIENT_SECRET` no `.env.producao` e na anotação do Bitwarden e
  reiniciar a aplicação. Com `MICROSOFT_CLIENT_SECRET_VENCIMENTO` preenchida,
  o início do console também avisa a partir de 45 dias antes.
* Chaves no `.env.producao` da máquina e na anotação do Bitwarden; valem
  para todos os tenants (a cada tenant novo, só acrescentar o endereço de
  retorno; o console mostra os próximos passos ao criar).

## 2. O que já está programado (2026-12-08)

Com `AMBIENTE=producao`, a aplicação **recusa iniciar** sem KMS, com chave
mestra no ambiente, com antivírus simulado, com e-mail sem usuário/senha/TLS
ou com a entrada de desenvolvimento ligada (`src/instrumentation.ts`).

| Peça | Onde | Variáveis |
|---|---|---|
| Ambiente | `src/config/ambiente.ts` | `AMBIENTE=producao` |
| E-mail SES | `src/server/email/transporte.ts` | `SMTP_HOST=email-smtp.sa-east-1.amazonaws.com`, `SMTP_PORT=587`, `SMTP_SEGURANCA=starttls`, `SMTP_USUARIO`, `SMTP_SENHA` (credenciais SMTP do SES, não a senha da conta), `EMAIL_REMETENTE` |
| Cofre KMS | `src/server/services/cripto/cofre-kms.ts` | `CRIPTO_COFRE=kms`, `KMS_CHAVE_ID=alias/mna-producao`, `KMS_REGIAO=sa-east-1`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`; `CRIPTO_CHAVE_MESTRA` **vazia**; `CRIPTO_CHAVE_INDICE` continua |
| Antivírus | `src/server/services/antivirus.ts` | `ANTIVIRUS=clamav` (o compose já define); ClamAV fora do ar = envio falha, nunca libera sem verificar |
| Cópia do banco | `scripts/banco-copia.mts` | `BACKUP_DATABASE_URL` (papel com BYPASSRLS), `BACKUP_BUCKET`, `BACKUP_REGIAO=sa-east-1`, `BACKUP_AVISO_URL` (opcional) |
| Contêineres | `Dockerfile`, `deploy/docker-compose.producao.yml`, `deploy/Caddyfile` | `SITE_ENDERECOS`, `EDITOR_ENDERECO`, `ACME_EMAIL`, `EDITOR_DOCX_SEGREDO` |

## 3. Antes de começar (decisões e conferências)

- [x] **Neon e BYPASSRLS:** o plano gratuito permite criar papel com
      `BYPASSRLS` (testado em 2026-12-08).
- [ ] **Termo da v0** revisado e enviado à DRW.
- [ ] **Logo e cores da DRW:** `docs/marca/drw/` (já atualizado).
- [ ] **E-mail que recebe os avisos** (certificado HTTPS, atualizações da
      máquina, monitor): um endereço da RGRUBER.
- [ ] `git push` em dia (a máquina clona do GitHub).

## 4. Passo a passo (na ordem)

### Passo 1. Contas com 2FA

Oracle Cloud, AWS, Neon, Inngest e Anthropic (chave da IA). Guardar as
credenciais e os códigos de recuperação num lugar seguro. Onde não houver
códigos de recuperação, cadastrar dois métodos em aparelhos diferentes
(autenticador no celular e passkey no computador).

* **Oracle:** região de origem **Brazil East (Sao Paulo)** no cadastro (não
  muda depois; os recursos gratuitos só existem nela). Códigos de desvio
  ("bypass codes") em My profile → Security. Feito em 2026-12-08.
* **AWS:** cadastro **padrão**, nunca a modalidade simplificada "AWS (new)"
  (nela a região é fixada pelo país: o Brasil cai em Ohio, sem São Paulo;
  conta criada assim em 2026-12-08 descartada, adendo ao ADR-0034).
  Conferir **antes de criar qualquer recurso**: há usuário raiz (e-mail e
  senha), o console tem seletor de região no topo e nele aparece "América
  do Sul (São Paulo) sa-east-1"; o endereço passa a mostrar
  `region=sa-east-1`. Sem seletor de região ou com "projetos" e "Builder ID"
  = modalidade errada: parar. Plano da conta: **pago** (sem mensalidade,
  paga pelo uso); o gratuito dá os mesmos créditos, mas não libera todos
  os serviços e fecha a conta sozinho após 6 meses sem upgrade. Créditos
  de cliente novo valem uma vez por pessoa: a conta criada em 2026-12-09
  (e-mail próprio da RGRUBER) ficou sem créditos por causa da conta
  descartada; custo previsto US$ 1–3/mês. Plano de **suporte**: ficar no
  Básico (gratuito); os planos de US$ 29+ são de atendimento, não da conta.
  2FA no usuário raiz (dois métodos), usuário de uso diário com 2FA e
  orçamento mensal de US$ 5 com aviso por e-mail. Fechar a conta "AWS (new)"
  depois que a nova estiver com 2FA e São Paulo conferido.
* **Neon:** 2FA e passkey (sem códigos de recuperação). Feito em 2026-12-08.
* **Inngest:** o plano gratuito não tem 2FA; senha longa e única (só recebe
  identificadores, ADR-0015).
* **Anthropic:** espaço de trabalho `producao-v0` com chave própria
  (`mna-producao-api-key`, criada em 2026-12-08) e limite de gasto mensal;
  a chave vai só no `.env.producao`. O acesso ao Console é protegido pelo
  e-mail de login.

### Passo 2. AWS em São Paulo (`sa-east-1`)

Feito em 2026-12-09 (detalhes em [contas-de-producao-v0.md](contas-de-producao-v0.md)). SES fora do modo de teste desde 2026-12-13 (cota de 50.000 e-mails por dia).

1. **S3:** dois buckets privados (bloqueio de acesso público ligado):
   * arquivos (ex.: `rgruber-mna-v0-arquivos`), com **versões** ligadas e regra
     CORS (o navegador envia direto ao S3 por link temporário; mesma regra
     de `scripts/arquivos-preparar-local.mjs`):
     ```json
     [{ "AllowedOrigins": ["https://mna.rgruber.com.br", "https://*.mna.rgruber.com.br"],
        "AllowedMethods": ["PUT", "GET"], "AllowedHeaders": ["*"], "MaxAgeSeconds": 3600 }]
     ```
   * cópias do banco (ex.: `rgruber-mna-v0-copias`), com regra de ciclo de vida
     apagando objetos com mais de 35 dias.
2. **KMS:** uma chave simétrica, alias `alias/mna-producao`.
3. **IAM:** um usuário da aplicação, só com chave de acesso (sem console),
   com permissão apenas em: `s3:GetObject`, `s3:PutObject`,
   `s3:DeleteObject` e `s3:ListBucket` nos dois buckets; `kms:Encrypt`,
   `kms:Decrypt` e `kms:GenerateDataKey` na chave.
4. **SES:** verificar o domínio `mna.rgruber.com.br` (registros DKIM, SPF e
   DMARC no Registro.br); pedir a saída do modo de teste ("sandbox"; a AWS
   responde em até 1 dia); criar as credenciais SMTP.

### Situação em 2026-12-14

No ar em `https://mna.rgruber.com.br` (console e `drw`, HTTPS da Let's
Encrypt). Feitos: passos 3 a 11, 12.1 (administrador do console com 2FA) e
12.2 (tenant `drw` com identidade visual: marca `#245C44`, secundária
`#3F9A6E`, destaque escolhido entre as sugestões da tela; o responsável é o
administrador da DRW). Testes iniciais OK pelo responsável.
Neon com as 106 migrações (aplicadas do computador local com o dono; a
máquina não tem a senha do dono). Faltam: completar a lista do teste final
(12.3) e o termo (12.4). A cópia local do `.env.producao` usada
na edição foi apagada; os valores estão no Bitwarden e na máquina.

### Passo 3. Máquina da Oracle (Ampere A1, Ubuntu LTS, São Paulo)

Andamento (2026-12-14): máquina `mna-v0-servidor` criada às 8h39 pelo script
de tentativas automáticas (13ª tentativa de hora em hora; ferramenta fora do
repositório), IP público 147.15.85.94; itens 3 e 4 feitos (fuso
America/Sao_Paulo; reinício automático às 04:00; o aviso por e-mail das
atualizações fica para quando houver envio de e-mail na máquina). A chave
`mna-v0` tem frase-senha: destravar uma vez por sessão com `ssh-add`.

Andamento (2026-12-09): chave SSH `mna-v0` criada em `%USERPROFILE%.ssh`
(a pasta precisa existir antes do `ssh-keygen`); rede `vcn-mna` criada pelo
assistente "Create VCN with Internet Connectivity" (subnet pública
`10.0.0.0/24`) e portas 80 e 443 abertas na "Default Security List for
vcn-mna". A máquina deu "Out of capacity" (conta em "Pay As You Go", adendo
ao ADR-0034): criar de novo escolhendo a rede existente e a subnet pública,
o que libera o IP público (criando a rede junto, o botão fica travado).

1. Criar a máquina com chave SSH (sem senha).
2. Na lista de segurança da rede ("Security List") da Oracle, liberar as
   portas 80 e 443.
3. Na máquina (terminal Linux):
   ```bash
   sudo apt update && sudo apt -y upgrade
   sudo apt -y install docker.io docker-compose-v2 git unattended-upgrades
   sudo usermod -aG docker $USER   # sair e entrar de novo no SSH
   sudo iptables -L INPUT -n --line-numbers   # achar a linha do REJECT
   sudo iptables -I INPUT 5 -p tcp --dport 80 -m state --state NEW -j ACCEPT
   sudo iptables -I INPUT 5 -p tcp --dport 443 -m state --state NEW -j ACCEPT
   sudo netfilter-persistent save
   sudo dpkg-reconfigure -plow unattended-upgrades
   ```
   As regras de 80 e 443 entram **antes** da linha do `REJECT` (na imagem
   da Oracle de 2026-12 ela é a 5ª; inseridas depois dela, nunca valem).
4. Atualização automática de segurança (ADR-0034, regra 10): em
   `/etc/apt/apt.conf.d/50unattended-upgrades`, ligar
   `Automatic-Reboot "true"`, `Automatic-Reboot-Time "04:00"` e
   `Mail` com o e-mail de avisos.

### Passo 4. Banco no Neon (região São Paulo)

Feito em 2026-12-09 (detalhes em contas-de-producao-v0.md).

1. Criar o projeto no Neon, região AWS São Paulo (feito em 2026-12-08:
   projeto `mna`, banco `mnadb`, PostgreSQL 17, igual ao ambiente local e ao
   `pg_dump` da cópia; papel com `BYPASSRLS` testado). Não ligar o
   "Better Auth" do Neon (o login é o da aplicação) nem usar o "Agent
   prompt"; usar a conexão direta, sem "pooler". Anotar o endereço de
   conexão do dono (é o `DATABASE_URL_MIGRACAO`).
2. No editor SQL do Neon, criar os papéis (trocar as senhas por valores
   fortes do gerenciador de senhas):
   ```sql
   CREATE ROLE mna_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
   CREATE ROLE mna_app_login LOGIN NOSUPERUSER NOBYPASSRLS IN ROLE mna_app PASSWORD 'SENHA_FORTE_1';
   CREATE ROLE mna_copia LOGIN NOSUPERUSER BYPASSRLS PASSWORD 'SENHA_FORTE_2';
   GRANT pg_read_all_data TO mna_copia;
   ```
3. Aplicar as migrações a partir do seu computador (PowerShell):
   ```powershell
   $env:DATABASE_URL_MIGRACAO = "<endereço do dono no Neon, com ?sslmode=require>"
   node scripts/db-migrar.mjs
   Remove-Item Env:DATABASE_URL_MIGRACAO
   ```

### Passo 5. Inngest

Feito em 2026-12-09: chaves do ambiente Production (event key `mna-v0` e
signing key) guardadas fora do repositório.

Criar o app no Inngest (plano gratuito) e anotar `INNGEST_EVENT_KEY` e
`INNGEST_SIGNING_KEY`. O registro do endereço vem no passo 9.

### Passo 6. DNS no Registro.br (zona `rgruber.com.br`)

Registros A apontando para o IP público da máquina: `mna`, `admin.mna`,
`drw.mna` e `editor.mna`. Conferir com `nslookup drw.mna.rgruber.com.br`
antes do passo 8 (o HTTPS só é emitido se o DNS já responder).

### Passo 7. Código e variáveis na máquina

```bash
sudo mkdir -p /opt/mna && sudo chown $USER /opt/mna
git clone <repositório privado do GitHub> /opt/mna   # chave de implantação só leitura
cd /opt/mna && cp .env.example .env.producao && chmod 600 .env.producao
nano .env.producao
```

Preencher o `.env.producao` (modelo: `.env.example`):

| Grupo | Valores |
|---|---|
| Ambiente | `AMBIENTE=producao`, `PRODUCT_NAME`, `APP_DOMINIO=mna.rgruber.com.br`, `DEV_ENTRAR_SO_COM_EMAIL=nao`, `TERMOS_DE_USO=` (vazio) |
| Banco | `DATABASE_URL` = `mna_app_login` no Neon; `BACKUP_DATABASE_URL` = `mna_copia` no Neon; nos dois, `?sslmode=verify-full` (sem `channel_binding`; evita o aviso do `pg` sobre `require`) |
| Sessão | `BETTER_AUTH_SECRET` novo (gerar; nunca o do local) |
| Arquivos | `S3_ENDPOINT` vazio, `S3_REGION=sa-east-1`, `S3_BUCKET=rgruber-mna-v0-arquivos`, `S3_ACCESS_KEY`/`S3_SECRET_KEY` do usuário IAM, `S3_FORCE_PATH_STYLE=false` |
| Chaves | `CRIPTO_COFRE=kms`, `KMS_CHAVE_ID=alias/mna-producao`, `KMS_REGIAO=sa-east-1`, `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY` do usuário IAM, `CRIPTO_CHAVE_MESTRA=` (vazia), `CRIPTO_CHAVE_INDICE` nova (comando do PowerShell da conferência final; o `pnpm cripto:gerar-chaves` grava no `.env` local) |
| E-mail | SMTP do SES (seção 2), `EMAIL_REMETENTE=nao-responda@mna.rgruber.com.br` |
| Tarefas | `INNGEST_DEV=` (vazio), `INNGEST_EVENT_KEY`, `INNGEST_SIGNING_KEY` |
| Cópia | `BACKUP_BUCKET=rgruber-mna-v0-copias`, `BACKUP_REGIAO=sa-east-1` |
| HTTPS | `SITE_ENDERECOS=mna.rgruber.com.br, admin.mna.rgruber.com.br, drw.mna.rgruber.com.br`, `EDITOR_ENDERECO=editor.mna.rgruber.com.br`, `ACME_EMAIL` = e-mail de avisos |
| Editor | `EDITOR_DOCX_URL=https://editor.mna.rgruber.com.br`, `EDITOR_DOCX_SEGREDO` novo (`EDITOR_DOCX_APLICACAO` e `EDITOR_DOCX_URL_INTERNA` já vêm do compose; não precisam estar aqui) |
| IA | `ANTHROPIC_API_KEY`, `IA_LIMITE_DIARIO` (teto de gasto) |

#### Conferência final do `.env.producao` (antes da primeira subida)

Lista que cresce durante os testes: cada variável que for mudada no `.env`
local para testar, ou que tiver um cuidado próprio, entra aqui. Conferir
linha a linha antes do passo 8.

- [ ] `TERMOS_DE_USO=` **vazio** (aceite dos termos desligado na v0). No
      computador local ficou `TERMOS_DE_USO=exigir` em 2026-12-11 para os
      testes; não copiar o `.env` local.
- [ ] `DEV_ENTRAR_SO_COM_EMAIL=nao` e `DEV_EMAIL_PADRAO=` vazio (a entrada
      só com e-mail nunca na produção).
- [ ] `API_DOCS_ENABLED=false`.
- [ ] `APP_PROTOCOLO=https` e `APP_DOMINIO=mna.rgruber.com.br`.
- [ ] Endereços do banco com `?sslmode=verify-full`, sem
      `&channel_binding=require`; usuário `mna_app_login` (nunca o dono
      `mnadb_owner`).
- [ ] Segredos **novos**, nunca os do computador local: `BETTER_AUTH_SECRET`,
      `EDITOR_DOCX_SEGREDO` e `CRIPTO_CHAVE_INDICE` (32 bytes em base64url,
      gerados pelo comando do PowerShell; o `pnpm cripto:gerar-chaves`
      grava no `.env` local). A `CRIPTO_CHAVE_INDICE` nunca muda depois
      que houver dados.
- [ ] `CRIPTO_COFRE=kms` e `CRIPTO_CHAVE_MESTRA=` vazia.
- [ ] `INNGEST_DEV=`, `INNGEST_BASE_URL=` e `INNGEST_SERVE_ORIGIN=` vazios.
- [ ] `S3_ENDPOINT=` vazio e `S3_FORCE_PATH_STYLE=false`.
- [ ] `FUNCIONALIDADES=` conferida (o que fica ligado na v0).
- [ ] Nenhuma linha de teste esquecida (comparar com o `.env.example`).

### Passo 8. Subir

```bash
cd /opt/mna
docker compose -f deploy/docker-compose.producao.yml --env-file .env.producao up -d --build
docker compose -f deploy/docker-compose.producao.yml --env-file .env.producao logs -f aplicacao
```

Na primeira vez o ClamAV leva alguns minutos baixando as assinaturas. O antivírus usa a imagem `clamav/clamav-debian` (a
`clamav/clamav`, Alpine, não tem versão ARM: a primeira subida, em 2026-12-14,
parou com "no matching manifest for linux/arm64"). Se a
aplicação recusar iniciar, o log diz qual variável falta. Conferir:
`https://mna.rgruber.com.br/api/status` responde 200 com cadeado válido.

**Atualizações seguintes** (sempre depois do `git push`; o código só chega
à máquina pelo GitHub):
```bash
bash /opt/mna/deploy/atualizar.sh
```
O script monta a imagem nova com o editor de Word pausado: em 2026-12-14 uma
montagem com tudo ligado esgotou os 12 GB e travou a máquina (reinício
forçado pela API da Oracle). A máquina tem também 6 GB de área de troca
(`/swapfile`, `vm.swappiness=10`).

### Passo 9. Registrar o endereço no Inngest

No painel do Inngest, "Sync app" com
`https://mna.rgruber.com.br/api/inngest`. As funções aparecem na lista.

### Passo 10. Cópia diária e teste de restauração

1. `crontab -e` na máquina:
   ```
   10 3 * * * cd /opt/mna && docker compose -f deploy/docker-compose.producao.yml --env-file .env.producao run --rm copia
   ```
2. Rodar uma vez na mão (mesmo comando, sem o horário) e conferir o arquivo
   `banco/AAAA-MM-DD.dump.enc` no bucket de cópias.
3. Restaurar num banco vazio (um segundo banco no Neon) com
   `restaurar AAAA-MM-DD <endereço> --confirmar` e anotar abaixo a data e o
   resultado.

Notas da execução (2026-12-14):
* O registro do agendamento vai para `/var/log/mna-copia.log`.
* O `pg_dump` exige a autoridade certificadora para validar o Neon:
  `PGSSLROOTCERT=system` no serviço `copia` do compose.
* O banco de teste foi criado pelo dono no SQL Editor do Neon, pertencendo a
  `mna_copia`. O Neon exige que o dono seja membro do papel para isso:
  `GRANT mna_copia TO mnadb_owner; CREATE DATABASE restauracao_teste OWNER
  mna_copia; REVOKE mna_copia FROM mnadb_owner;`. Para apagar depois do
  teste vale o mesmo: `GRANT mna_copia TO mnadb_owner; DROP DATABASE
  restauracao_teste; REVOKE mna_copia FROM mnadb_owner;`.

### Passo 11. Monitoramento

* Monitor de disponibilidade gratuito (ex.: UptimeRobot) chamando
  `https://mna.rgruber.com.br/api/status` a cada 5 minutos, com aviso por
  e-mail; se quiser, um segundo monitor para `BACKUP_AVISO_URL`.
* Dependabot ligado no GitHub (alertas e atualizações de segurança; `.github/dependabot.yml` semanal). Feito em 2026-12-14, junto com o monitor "MNA v0" no UptimeRobot (5 minutos, aviso por e-mail).

### Passo 12. Primeiro acesso, tenant DRW e teste final

1. **Administrador do console** (do seu computador; os scripts não vão no
   contêiner da aplicação): criar um arquivo **fora do repositório**, ex.
   `C:\Users\<você>\mna-v0.env`, só com `DATABASE_URL` (`mna_app_login` no
   Neon), as variáveis de e-mail e chaves do passo 7 e `APP_DOMINIO`.
   Depois:
   ```powershell
   pnpm.cmd exec tsx --env-file=C:\Users\<você>\mna-v0.env scripts/console-convidar-admin.mts <seu e-mail> "<Seu nome>"
   ```
   Apagar o arquivo depois. O convite chega por e-mail; senha e 2FA no
   navegador, em `admin.mna.rgruber.com.br`.
2. **Tenant DRW:** no console, "Cadastrar tenant" com endereço `drw`
   (os cadastros padrão vêm sozinhos); identidade visual com o logo de
   `docs/marca/drw/`; ligar a IA externa no tenant; convidar o
   administrador da DRW.
3. **Teste final com dados fictícios** antes dos reais:
   - [ ] entrar no console e no tenant, com 2FA;
   - [ ] enviar um documento e ver "Disponível";
   - [ ] arquivo de teste EICAR bloqueado pelo antivírus;
   - [ ] e-mail de convite chegando (e fora da caixa de spam);
   - [ ] abrir e salvar um Word no editor (nova versão no data room);
   - [ ] "Melhorar a resposta com IA" respondendo;
   - [ ] apagar os dados fictícios do teste.
4. Termo da v0 assinado pela DRW → liberar os acessos.

## 5. Registro da publicação

| Item | Data | Resultado |
|---|---|---|
| Teste de restauração da cópia do banco | 2026-12-14 | OK: cópia de 2026-12-14 (0,3 MB) restaurada em `restauracao_teste`; 96 tabelas, 106 migrações, 1 usuário (console) |
| Publicação da v0 | 2026-12-14 | No ar; tenant `drw` criado; testes iniciais OK |
