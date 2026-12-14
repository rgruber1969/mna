# Contas da produção v0: escolhas e passo a passo

Registro das contas abertas para a publicação da v0 (tenant DRW), por
plataforma: o que foi escolhido, o passo a passo seguido e os cuidados
aprendidos no caminho. Complementa o passo 1 de
[publicacao-v0-drw.md](publicacao-v0-drw.md). Sem senhas, códigos ou
chaves: eles ficam guardados fora do repositório, em lugar seguro.

## Regras gerais

- 2FA em todas as contas que oferecem. Onde não há códigos de recuperação,
  dois métodos em aparelhos diferentes: autenticador no celular e passkey
  no computador (Windows Hello).
- Senhas longas e únicas, guardadas em lugar seguro fora do computador de
  trabalho. Gerenciador de senhas: deixado para depois por decisão do
  responsável (2026-12-08).
- Nunca colar senha, chave ou código no chat do assistente.
- O e-mail de login de cada conta é a chave de recuperação dela: o e-mail
  da RGRUBER precisa ter 2FA.

## E-mail da RGRUBER (Zoho)

Feito em 2026-12-09.

- 2FA da caixa da RGRUBER pelo aplicativo do Zoho: protege também as contas
  que entram ou se recuperam por esse e-mail (Anthropic, AWS).
- Apelido `aws@` criado para a conta da AWS (a AWS exige um e-mail por
  conta, e o da conta descartada não podia ser reaproveitado):
  1. Painel de administração do Zoho Mail (`mailadmin.zoho.com`).
  2. **Usuários** → o próprio usuário → **Apelidos de e-mail** →
     **Adicionar**.
  3. Apelido `aws`, domínio da RGRUBER; **"Definir como endereço da caixa
     de correio" desmarcado** (marcado, o apelido viraria o endereço
     principal).
  4. Teste: e-mail enviado de outra conta chegou na caixa.
- Cuidado: **"Roteamento de e-mail"** é outra coisa (desvia o domínio para
  outro servidor); não usar para criar apelido.

## Oracle Cloud

Feito em 2026-12-08.

1. Cadastro com região de origem **Brazil East (Sao Paulo)**. Ela não muda
   depois, e os recursos gratuitos só existem nela.
2. 2FA com o **Oracle Mobile Authenticator** no celular.
3. Sugerido: gerar os **códigos de desvio** ("bypass codes") em My profile →
   Security e guardá-los; eles fazem o papel de códigos de recuperação.

4. **Pay As You Go (2026-12-09):** a criação da máquina deu "Out of
   capacity" (também com 1 OCPU e 6 GB). A conta passou para pagamento por
   uso (adendo ao ADR-0034), com orçamento e aviso por e-mail. Os recursos
   Always Free continuam gratuitos; conferir o selo "Always
   Free-eligible" antes de criar qualquer coisa.
5. **Upgrade parado (2026-12-13):** desde o pedido, a página "Upgrade and
   Manage Payment" mostra "Your upgrade is in progress" e a conta segue como
   Free Tier, sem e-mail de confirmação; "Out of capacity" na A1 desde então.
   Chamado **4-0004530942** (técnico, severidade crítica) aberto em
   2026-12-13, e chamado de cobrança **17019518** (Billing Support,
   citando o primeiro) no mesmo dia. A Oracle pediu nome completo, endereço e comprovante
   (conta de pessoa física); enviados em 2026-12-13, e o suporte abriu um
   chamado interno para concluir o upgrade (sem prazo informado). Em paralelo, tentativas automáticas de criar a máquina A1 por
   script com chave de API (ferramenta fora do repositório, em
   `C:\dev\mna-oracle`; só cria a máquina gratuita revisada).

Limites do plano gratuito (Always Free) relevantes para a v0: máquina Ampere
A1 com até 2 OCPU e 12 GB de memória; 200 GB de disco no total; 10 TB de
saída por mês. A Oracle pode recolher máquinas ociosas (CPU, rede e memória
abaixo de 20% por 7 dias).

## Neon (banco de dados)

Feito em 2026-12-08.

1. Projeto `mna`, banco `mnadb`, **PostgreSQL 17**, igual ao ambiente local
   e ao cliente de cópia do `Dockerfile`. O primeiro projeto saiu em 18 e
   foi recriado em 17.
2. Na criação: **não** ligar o "Neon Auth / Better Auth" (o sistema já tem
   o próprio) e **não** usar as telas "Prefer to use your coding agent?" nem
   o prompt para agente.
3. Usar a **conexão direta** (sem "pooler") no endereço do banco.
4. Teste no editor SQL: o papel dono tem `rolbypassrls = t` e o plano
   gratuito deixa criar papel com `BYPASSRLS` (necessário para a cópia
   diária).
5. 2FA e passkey ligados. O Neon não oferece códigos de recuperação.
6. Passo 4 do roteiro (feito em 2026-12-09): papéis `mna_app` (sem login),
   `mna_app_login` (login, respeita o RLS) e `mna_copia` (login,
   `BYPASSRLS`, leitura de tudo) criados no editor SQL e conferidos em
   `pg_roles`; migrações aplicadas do computador com o endereço do dono.
   Senhas geradas no PowerShell (só letras e números, para não quebrar o
   endereço de conexão) e guardadas fora do repositório.
7. Cuidados aprendidos: o editor SQL guarda no "History" o texto rodado,
   com senhas (apagar o item depois); no `Read-Host`, colar o endereço só
   quando ele perguntar, nunca dentro das aspas (a senha do dono vazou numa
   imagem assim e foi trocada em "Roles → Reset password"); tirar
   `&channel_binding=require` do endereço copiado do Neon.

## Inngest (tarefas em segundo plano)

Feito em 2026-12-09.

- O plano gratuito (Hobby) **não tem 2FA**. Risco aceito: o Inngest só
  recebe identificadores, nunca dados (ADR-0015).
- A senha não fica no menu da organização (Settings, Members): foi trocada
  por **"Forgot password?"** na tela de login (`app.inngest.com/sign-in`),
  numa janela anônima, por uma senha longa e única.

## Anthropic (IA)

Feito em 2026-12-08.

1. Organização individual paga por créditos, no Console da Anthropic.
2. **Espaço de trabalho `producao-v0`** com chave própria
   (`mna-producao-api-key`), separada da chave do desenvolvimento.
3. A chave vai só no `.env.producao` da máquina, nunca no repositório.
4. **Limites de gasto:** organização em US$ 20 por mês. Sugerido separar
   por espaço (Limites → caixa do espaço → Definir limite): organização
   US$ 30, `producao-v0` US$ 15, `Default` US$ 15, e um aviso por e-mail em
   80%. Sem um limite próprio, o desenvolvimento pode gastar o teto e
   parar a produção.
5. A Anthropic não mostra opção de 2FA nessa conta: o login é pelo e-mail
   da RGRUBER, protegido pelo 2FA do Zoho.
6. Lista de IPs permitidos: desnecessária na v0 (vale para a organização
   inteira, inclusive o Console); anotada no backlog para a versão cliente.
7. Saldo de créditos baixo: recarregar antes de a DRW usar; recarga
   automática desligada.

## AWS (arquivos, chaves e e-mail)

Feito em 2026-12-09.

**Conta descartada (2026-12-08):** o primeiro cadastro, com "Continuar com
Google", caiu na modalidade simplificada **"AWS (new)"**. Nela a região é
fixada pelo país do endereço (Brasil → Ohio, `us-east-2`) e São Paulo não
existe. Liberar exigiria "ativar recursos avançados", que é irreversível
(adendo ao ADR-0034). Sinais da modalidade errada: login com Google ou
"Builder ID", "projetos", sem usuário raiz, sem seletor de região.

**Cadastro certo:**

1. Endereço do cadastro padrão: `https://portal.aws.amazon.com/billing/signup`.
   A tela deve dizer **"Sign up for AWS (advanced)"** e pedir **"Root user
   email address"** e **"AWS account name"**.
2. E-mail do usuário raiz: o apelido `aws@` da RGRUBER. Nome da conta:
   `rgruber aws`.
3. **Plano pago** (sem mensalidade, paga só o uso). O gratuito dá os mesmos
   créditos, mas não libera todos os serviços e fecha a conta sozinho após
   6 meses sem upgrade.
4. Contato com país Brazil (aqui não define região). Nome e endereço iguais
   aos do titular do cartão.
5. Aviso "not eligible for new customer credits": os dados já estavam na
   conta descartada; créditos valem uma vez por pessoa. Confirmado sem
   créditos (custo previsto US$ 1–3 por mês).
6. Plano de suporte **Basic (gratuito)**. Os de US$ 29 ou mais são de
   atendimento, não da conta.

**Conferências e proteção:**

1. **Região:** abrir o S3 e escolher no seletor do topo **"América do Sul
   (São Paulo)"**; o endereço mostra `region=sa-east-1`. Páginas globais
   (IAM, Conta, Faturamento) mostram "Global" com as regiões travadas: é
   normal. São Paulo já vem habilitada; não mexer em "Manage Regions".
2. **2FA do usuário raiz:** nome no canto → **Credenciais de segurança** →
   **Atribuir dispositivo com MFA**:
   - `celular`: aplicativo autenticador, dois códigos seguidos;
   - `computador`: chave de acesso (passkey). Só funciona numa sessão que
     entrou com 2FA: sair, entrar de novo com o código do celular e então
     cadastrar.
3. **Nunca criar "Chaves de acesso" (access keys) do usuário raiz.** Na
   mesma página, a seção "Chaves de acesso" é credencial de programa, sem
   2FA; nada a ver com passkey. A credencial do sistema será de um usuário
   próprio, com permissão mínima (passo 2 do roteiro).
4. **Orçamento:** Budgets → Criar orçamento → modelo "Orçamento de custo
   mensal" → **US$ 5**, aviso no e-mail `aws@`. Nome: "Custo Mensal".
5. **Usuário do dia a dia `aws_adm_rgruber`** (IAM → Usuários → Criar
   usuário):
   - acesso ao console marcado; senha personalizada forte (16 ou mais
     caracteres); "criar nova senha no próximo login" desmarcado;
   - **duração do login: 1 hora** (duração personalizada);
   - anexar políticas diretamente: **AdministratorAccess**;
   - endereço de login do console anotado em lugar seguro. O arquivo .csv
     baixado (traz a senha em texto aberto) ficou um tempo no Google Drive
     e foi **apagado**;
   - 2FA: **`adm-celular`** e **`adm-computador`**. Os nomes de MFA valem
     para a conta inteira: repetir `celular` dá "MFA device already
     exists".
6. **Faturamento visível para o IAM:** como usuário raiz, Conta → "Acesso
   de usuários e funções do IAM às informações de faturamento" → Editar →
   Ativar. Conferido entrando como `aws_adm_rgruber`: Billing and Cost
   Management mostra o orçamento OK e o monitor de anomalias ativo ("Data
   unavailable" nas primeiras 24 horas é normal).
7. Usuário raiz só para emergências; o dia a dia é com `aws_adm_rgruber`.

**Fechar a conta descartada:** `settings.aws.com` → **Projetos** → o
projeto → **Close project**; depois **Ações** → **Close management
account**. Feito em 2026-12-09 (projeto "Closed", conta gerencial
encerrada). Pode ser reaberta pelo Suporte por 90 dias; o perfil Builder
ID é gratuito e pode ficar.

**Passo 2 do roteiro (feito em 2026-12-09, como `aws_adm_rgruber`, em São
Paulo):**

1. **Bucket de arquivos `rgruber-mna-v0-arquivos`:** propósito geral,
   **namespace global** (o regional da conta acrescenta sufixo ao nome e não
   foi testado com o sistema), ACLs desabilitadas, acesso público
   bloqueado, **versionamento ativado**, SSE-S3, Standard, sem bloqueio de
   objeto. CORS na aba Permissões (PUT e GET só dos endereços do sistema).
2. **Bucket de cópias `rgruber-mna-v0-copias`:** igual, mas **sem
   versionamento**; regra de ciclo de vida `apagar-apos-35-dias` (todos os
   objetos, expirar versões atuais em 35 dias).
3. **Chave KMS `alias/mna-producao`:** simétrica, criptografar e
   descriptografar, origem KMS, região única; administrador
   `aws_adm_rgruber`; usuários da chave vazio; política gerada sem edição
   (o bloco "Enable IAM User Permissions" deixa o IAM dar o uso).
4. **Usuário do sistema `mna-v0-sistema`:** **sem console**; política
   própria `mna-v0-sistema` (Get, Put e Delete de objetos e ListBucket nos
   dois buckets; Encrypt, Decrypt e GenerateDataKey na chave); chave de
   acesso "Aplicação executada fora da AWS", descrição
   `servidor-oracle-v0`, anotada em lugar seguro. O aviso do IAM Roles
   Anywhere foi aceito na v0 (backlog: credenciais temporárias ou rotação
   na versão cliente). Cuidado: o assistente de criar usuário vem com o
   acesso ao console marcado; desmarcar.
5. **SES:**
   - menu lateral pelo ícone no canto superior esquerdo (a página inicial
     do SES esconde "Identidades");
   - identidade de **domínio** `mna.rgruber.com.br`, Easy DKIM RSA 2048;
   - DNS do `rgruber.com.br` fica no **Registro.br** (o Zoho só recebe os
     e-mails): 3 CNAME de DKIM e o TXT `_dmarc.mna` com
     `v=DMARC1; p=none;`, nomes sem o final `.rgruber.com.br`; domínio
     **Verificado** no mesmo dia;
   - plano de preços **Essentials** (sem mensalidade, US$ 0,16 por mil
     e-mails); não escolher Pro nem Enterprise;
   - pedido de saída do modo de teste enviado (transacional, site
     `https://www.rgruber.com.br`, porque o endereço do sistema ainda não
     existia); o formulário não tem mais campo de descrição; resposta em
     até 96 horas no `aws@`; **aprovado em 2026-12-13**: fora do modo
     de teste, cota de 50.000 e-mails por dia;
   - credenciais SMTP pelo card **"Credenciais SMTP do IAM"** →
     **"Criar credenciais do IAM"**, usuário `mna-v0-smtp` (só
     `ses:SendRawEmail`). **Não usar** o card "Gerenciador de e-mail SMTP"
     nem o assistente do Mail Manager (taxas próprias, serve para receber
     e-mails). Endpoint `email-smtp.sa-east-1.amazonaws.com`, porta 587,
     STARTTLS.

**Próximo:** passo 3 do roteiro (máquina da Oracle).
