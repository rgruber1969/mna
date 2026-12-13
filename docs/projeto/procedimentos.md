# Procedimentos

Passo a passo das rotinas da equipe. Cada seção `##` vira um cartão na aba
Procedimentos da página Documentação do console, com botão "Copiar" em cada
comando. Comandos de PowerShell rodam em `C:\dev\mna`; os de Linux, na
máquina da v0, por SSH.

## Backup diário (local)

O que cada comando guarda (duas "caixas"):

- **`git push`**: o que está no git (código e documentos de `docs/`). Vai
  para o GitHub, que serve só de backup.
- **`pnpm.cmd backup:gerar`**: o que fica fora do git (banco local, arquivos
  enviados no ambiente local e o `.env`). Tranca tudo com a `BACKUP_SENHA`
  num arquivo novo (`mna-backup-AAAA-MM-DD-HHMM.enc`) na pasta
  `BACKUP_LOCAL_PASTA` do `.env` (Google Drive), que sincroniza sozinha. A
  cada backup, apaga os antigos: ficam 7 diários e 4 semanais. Não entra no
  Git (desde 2026-12-13).

Passo a passo:

1. Abrir o terminal na pasta do projeto:
   ```powershell
   cd C:\dev\mna
   ```
2. Gerar o backup criptografado:
   ```powershell
   pnpm.cmd backup:gerar
   ```
3. Enviar o código:
   ```powershell
   git push
   ```

Cuidados:

- Uma vez por dia, não a cada entrega.
- Dia só de documentos (sem usar o sistema local): o `git push` sozinho já
  guarda tudo o que mudou; o backup pode ficar para o dia seguinte.
- Use `pnpm.cmd` no PowerShell: o atalho `pnpm` (arquivo `pnpm.ps1`) é
  bloqueado pela política de scripts do Windows ("a execução de scripts foi
  desabilitada").
- Sem a `BACKUP_SENHA` o backup não abre: guarde-a fora do computador.
- Confira de vez em quando que o Google Drive está sincronizando (ícone na
  bandeja do Windows): o backup só sai do computador por ele.

## Restaurar o backup local

1. Subir os serviços:
   ```powershell
   docker compose up -d
   ```
2. Restaurar:
   ```powershell
   pnpm.cmd backup:restaurar -- --confirmar
   ```
3. Conferir a entrada em `exemplo.localhost:3000`.

Usa o backup mais recente da pasta `BACKUP_LOCAL_PASTA`. Para um mais antigo,
acrescente `--arquivo "<caminho do .enc>"` depois de `--confirmar`.

## Cópia diária do banco (v0)

Automática às 03:10, pelo cron da máquina. Para conferir ou testar, na
máquina:

1. Listar as cópias:
   ```bash
   docker compose -f deploy/docker-compose.producao.yml --env-file .env.producao run --rm copia listar
   ```
2. Testar a restauração num banco vazio e anotar o resultado em
   `publicacao-v0-drw.md`:
   ```bash
   docker compose -f deploy/docker-compose.producao.yml --env-file .env.producao run --rm copia restaurar AAAA-MM-DD <banco vazio> --confirmar
   ```

## Publicar a v0

Roteiro completo em `docs/projeto/publicacao-v0-drw.md`:

1. Contas com 2FA (Oracle, AWS, Neon, Inngest).
2. AWS em São Paulo: S3, KMS, IAM e SES.
3. Máquina, banco, DNS e variáveis.
4. Subir os contêineres e registrar o Inngest.
5. Cópia diária e monitoramento.
6. Primeiro administrador, tenant DRW e teste final.

## Atualizar a v0 depois de uma entrega

Na máquina:

```bash
cd /opt/mna && git pull
docker compose -f deploy/docker-compose.producao.yml --env-file .env.producao up -d --build
```

Mudou o esquema do banco: aplicar as migrações antes (passo 4 do roteiro).

## Primeiro acesso ao console (local)

1. Convidar:
   ```powershell
   pnpm.cmd console:convidar-admin <e-mail> "<Nome>"
   ```
2. Abrir o link do e-mail (Mailpit em `http://localhost:8025`), criar a
   senha e o 2FA.

## Rotinas de segurança (ADR-0034, regra 10)

- Atualização automática diária do sistema da máquina (resumo por e-mail).
- Dependabot: revisar os pedidos semanais no GitHub.
- Monitor de disponibilidade com alerta por e-mail.
- Teste de restauração da cópia do banco uma vez por mês.
