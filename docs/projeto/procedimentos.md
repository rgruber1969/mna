# Procedimentos

Passo a passo das rotinas da equipe. Cada seção `##` vira um cartão na aba
Procedimentos da página Documentação do console, com botão "Copiar" em cada
comando. Comandos de PowerShell rodam em `C:\dev\mna`; os de Linux, na
máquina da v0, por SSH.

## Backup diário (local)

O que cada comando guarda (duas "caixas", que não se misturam desde
2026-12-13):

| | `git push` (GitHub) | `pnpm.cmd backup:gerar` (Google Drive) |
|---|---|---|
| O que vai | Código-fonte, scripts, configurações sem segredo e documentos (`docs/`) | Banco de dados local (cópia completa), arquivos enviados no ambiente local (data room, anexos, logos) e o `.env` |
| O que não vai | `.env`, banco, arquivos enviados, `node_modules`, `.next` e a pasta `backup/` | Código-fonte (esse está no GitHub) |
| Onde fica | Repositório privado no GitHub | Pasta `BACKUP_LOCAL_PASTA` do `.env` (Google Drive, sincroniza sozinha) |
| Proteção | Repositório privado | Arquivo trancado com a `BACKUP_SENHA` (AES-256-GCM) |
| Versões | Todo o histórico de commits | Um arquivo por backup (`mna-backup-AAAA-MM-DD-HHMM.enc`); a cada backup, ficam o mais recente de cada um dos últimos 7 dias e um por semana das 4 semanas anteriores, e os demais são apagados |

Para recuperar tudo num computador novo são precisos os dois: o código (do
GitHub) e o backup (do Drive), com a `BACKUP_SENHA`.

Histórico (2026-12-13): até essa data o backup era um único arquivo
`backup/mna-backup.enc` commitado no Git, e cada versão ficava para sempre no
histórico (chegou a 74 MB por arquivo e ~470 MB no repositório). O histórico
foi limpo e manteve só 3 versões antigas (18/11, 29/11 e 13/12). Uma cópia
completa do repositório de antes da limpeza ficou no Drive, na mesma pasta:
`mna-repositorio-antes-da-limpeza-2026-12-13.bundle` (a rotação não a
apaga). Decisão no adendo de 2026-12-13 ao ADR-0002.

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
  Ela fica no `.env` (para o script rodar sozinho) e no gerenciador de
  senhas; nunca num arquivo solto no Google Drive, que é onde fica o backup.
  Tem no mínimo 16 caracteres; não é a chave em si: vira a chave pelo
  scrypt, de propósito lento contra tentativas. Trocar a senha só vale para
  os backups seguintes: os antigos continuam abrindo apenas com a senha
  antiga.
- O `.env` só vai para o Drive dentro do arquivo trancado: o Google (ou
  quem entrar na conta) vê apenas bytes embaralhados. Nunca copiar o `.env`
  aberto para a nuvem.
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

Num computador novo:

1. Instalar Git, Node, pnpm, Docker e o Google Drive; esperar a pasta de
   backups sincronizar.
2. Baixar o código e instalar as dependências:
   ```powershell
   git clone https://github.com/rgruber1969/mna.git C:\dev\mna
   ```
   ```powershell
   cd C:\dev\mna; pnpm.cmd install; docker compose up -d
   ```
3. Informar a senha e a pasta só nesta janela do terminal:
   ```powershell
   $env:BACKUP_SENHA="<senha do gerenciador de senhas>"
   ```
   ```powershell
   $env:BACKUP_LOCAL_PASTA="G:\Meu Drive\...\bkp"
   ```
4. Restaurar (a primeira vez recria o `.env` e para):
   ```powershell
   pnpm.cmd backup:restaurar -- --confirmar
   ```
5. Preparar o banco e restaurar de novo (agora banco e arquivos):
   ```powershell
   pnpm.cmd db:preparar
   ```
   ```powershell
   pnpm.cmd backup:restaurar -- --confirmar
   ```
   ```powershell
   pnpm.cmd db:migrar:teste
   ```

Recuperar algo do histórico de antes de 2026-12-13 (só se precisar): o
arquivo `mna-repositorio-antes-da-limpeza-2026-12-13.bundle` do Drive é um
repositório completo; vira uma pasta comum com:
```powershell
git clone "<caminho do .bundle>" C:\dev\mna-antigo
```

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
