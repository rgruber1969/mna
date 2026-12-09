---
status: aceito
date: 2026-12-08
decision-makers: Ricardo Gruber
scope: plataforma
---

# Produção restrita (v0) em servidor gratuito no Brasil, com serviços gerenciados baratos em volta

## Contexto e problema

Antes da versão para clientes, a aplicação precisa ir para produção numa
**versão restrita**: um tenant, poucas pessoas de um lado só, mas com
**dados reais**. A restrição é de custo: só serviços gratuitos, ou pagos se
muito baratos (alguns dólares por mês). A recomendação anterior para o
piloto (Google Cloud Run em São Paulo) esbarrou em dois pontos: o Cloud Run
na região de São Paulo não aceita domínio próprio sem um balanceador de
carga pago (cerca de US$ 18/mês); e a busca por assunto (modelo local de
~1,1 GB, ADR-0031) e o OCR (ADR-0029) precisam de bastante memória e de
leituras longas, o que pesa nos planos "serverless" gratuitos.

## Fatores de decisão

* Custo de US$ 0 a poucos dólares por mês.
* Dados no Brasil sempre que possível (LGPD, ADR-0006 e 0007).
* Exigências que continuam valendo com dados reais: cofre de chaves
  (ADR-0017), antivírus real (ADR-0016), e-mail autenticado (ADR-0014),
  backup testado.
* Memória e tempo para o modelo de busca e o OCR; domínio próprio com
  subdomínio por tenant (ADR-0011).
* Uma pessoa operando: pouca manutenção e alertas claros.

## Alternativas consideradas

Onde roda a aplicação:

* (A) Máquina virtual gratuita da Oracle Cloud ("Always Free") em São Paulo.
* (B) Google Cloud Run nos EUA, com o mapeamento de domínio em
  pré-lançamento.
* (C) Vercel Pro (US$ 20/mês).

Peças em volta, cada uma com duas opções: banco (Neon gratuito ×
Postgres na própria máquina), arquivos (S3 São Paulo × Cloudflare R2),
antivírus (GuardDuty × ClamAV na própria máquina), chave-mestra (AWS KMS ×
arquivo na máquina), e-mail (Amazon SES São Paulo × Resend gratuito).

## Decisão

Escolhas do responsável em 2026-12-08: **(A)** para a aplicação; **Neon
gratuito** para o banco; **S3 São Paulo** para os arquivos; **ClamAV na
própria máquina** para o antivírus; **AWS KMS** para a chave-mestra;
**Amazon SES São Paulo** para o e-mail. Motivo geral: custo de cerca de
US$ 1 a 3 por mês, dados no Brasil e memória de sobra para o modelo de
busca e o OCR.

Regras:

1. **Aplicação** numa máquina virtual gratuita da Oracle Cloud (Ampere,
   até 4 processadores e 24 GB de memória) na região São Paulo, com
   sistema Linux de suporte longo, em contêineres (aplicação, ClamAV e
   servidor web com HTTPS automático).
2. **HTTPS:** certificado por endereço, emitido e renovado automaticamente
   pelo servidor web (sem certificado coringa); cada tenant novo exige um
   registro de DNS.
3. **Banco** no plano gratuito do Neon, na região São Paulo (a confirmar
   na criação; se não houver, a região mais próxima, registrada como
   transferência internacional). Além da restauração do próprio Neon,
   **cópia diária** criptografada no S3 São Paulo, com teste de
   restauração anotado.
4. **Arquivos** no S3 São Paulo, privados e com versões (ADR-0012).
5. **Antivírus:** ClamAV na própria máquina, com assinaturas atualizadas
   automaticamente; verifica todo arquivo enviado antes de ficar
   disponível, inclusive os anexos de cadastro, antes da criptografia
   (resolve a lacuna do GuardDuty com arquivos criptografados). Adendo ao
   ADR-0016.
6. **Chave-mestra no AWS KMS** (São Paulo), no esquema de envelope do
   ADR-0017; nenhuma chave-mestra em arquivo ou variável da máquina.
7. **E-mail** pelo Amazon SES São Paulo, por SMTP **com usuário, senha e
   conexão segura (TLS)**, domínio autenticado (SPF, DKIM, DMARC).
8. **Tarefas em segundo plano** no Inngest gratuito (só identificadores,
   ADR-0015).
9. **Editor de Word no navegador** (ADR-0026) **ligado na v0**, no mesmo
   servidor, em contêiner próprio (sem custo). **IA externa da etapa 1**
   (ADR-0023) **ligada no tenant da v0**: o motor local responde primeiro
   e "Melhorar a resposta com IA" usa a chave da Anthropic (pago por uso,
   dos créditos da conta), com os termos comerciais e o acordo de
   tratamento de dados da Anthropic e a Anthropic listada no termo da v0.
   **Login com Google e Microsoft fica para depois** (decisões do
   responsável em 2026-12-08).
10. **Atualizações de segurança** (aprovada pelo responsável em 2026-12-08):
    atualização automática diária só dos pacotes de segurança do sistema,
    com reinício programado de madrugada quando necessário e resumo por
    e-mail; Dependabot no repositório (gratuito) abrindo pedidos de
    atualização das imagens dos contêineres e dos pacotes com alerta de
    segurança, aplicados depois dos testes; monitor gratuito de
    disponibilidade com alerta por e-mail. Contêineres nunca se atualizam
    sozinhos sem teste.
11. **Acesso à máquina** só por chave SSH, sem senha, com firewall
    liberando apenas HTTPS (e HTTP para redirecionar e emitir
    certificados); credenciais e chaves no gerenciador de senhas.
12. Projetos, bancos, buckets e chaves **separados** da demonstração, que
    continua só com dados fictícios.

### Consequências

* Positiva: custo de cerca de US$ 1 a 3/mês (KMS, S3 e SES; créditos
  iniciais da AWS tendem a zerar no começo); dados no Brasil; memória para
  o modelo de busca, o OCR e o editor de Word; sem
  limite de tamanho de arquivo imposto pela hospedagem.
* Positiva: um antivírus único para todos os arquivos, inclusive os
  criptografados.
* Negativa: nós cuidamos da máquina (atualizações, firewall, disco);
  depende de uma pessoa. Mitigado pela regra 10 e pela regra 11.
* Negativa (risco aceito): a Oracle pode recusar cadastros ou recolher
  máquinas gratuitas ociosas; o Neon gratuito tem limite de 1 GB e pode
  "dormir". Mitigado pela cópia diária do banco e pela imagem dos
  contêineres guardada no repositório, que permite subir em outro lugar.
* Negativa: ClamAV detecta menos que antivírus comerciais.
* Exige programação antes de subir: KMS, ClamAV, SMTP autenticado com
  TLS, montagem dos contêineres de produção e cópia diária do banco.

### Confirmação

* A aplicação recusa iniciar em produção sem KMS, sem antivírus real ou
  com SMTP sem autenticação (verificação na partida, com teste).
* Teste de restauração da cópia do banco anotado em `producao.md`.
* Revisão do passo a passo de publicação antes dos dados reais.

## Prós e contras das alternativas

### (A) Máquina virtual gratuita da Oracle Cloud em São Paulo

* Prós: gratuita sem prazo; no Brasil; memória e processamento de sobra;
  sem limites de tempo de leitura ou de tamanho de envio; HTTPS automático
  para qualquer subdomínio.
* Contras: manutenção por nossa conta; risco de recusa de cadastro ou de
  recolhimento de máquina ociosa.

### (B) Google Cloud Run nos EUA

* Prós: gratuito; sem servidor para cuidar.
* Contras: aplicação fora do Brasil; mapeamento de domínio em
  pré-lançamento, não recomendado para produção; sem certificado coringa;
  partida lenta com o modelo de busca de 1,1 GB.

### (C) Vercel Pro

* Prós: sem servidor para cuidar; caminho já descrito para a produção
  futura.
* Contras: US$ 20/mês, fora do orçamento da v0; limites de memória, tempo e
  tamanho de envio para o OCR e o modelo de busca.

### Peças em volta

* Neon gratuito: gerenciado e com restauração; limite de 1 GB. Postgres na
  máquina: sem limite, mas backup e atualização por nossa conta.
* S3 São Paulo: no Brasil, centavos. R2: gratuito, fora do Brasil.
* ClamAV na máquina: gratuito, verifica tudo, detecção menor. GuardDuty:
  detecção melhor, centavos, não verifica arquivos já criptografados.
* KMS: cerca de US$ 1/mês por chave, ninguém vê a chave. Arquivo na
  máquina: gratuito, mas quem acessa a máquina veria a chave.
* SES São Paulo: no Brasil, centavos, exige liberação da AWS. Resend:
  gratuito, fora do Brasil.

## Mais informações

* Relacionados: ADR-0003 (banco), ADR-0011 (endereços), ADR-0012
  (arquivos), ADR-0014 (e-mail), ADR-0015 (tarefas), ADR-0016 (antivírus;
  adendo), ADR-0017 (chaves), ADR-0029 (OCR), ADR-0031 (busca por assunto).
* Revisitar ao passar para a versão para clientes (produção futura em
  `docs/projeto/producao.md`), ou se a máquina gratuita for recolhida.
* Adendo (2026-12-08): o passo a passo da publicação da v0 e o registro do
  teste de restauração da cópia do banco passaram para
  `docs/projeto/publicacao-v0-drw.md`; `producao.md` ficou só como
  referência da produção futura e do piloto BT.
* Adendo (2026-12-08): a conta da AWS precisa ser criada pelo cadastro
  padrão. Na modalidade simplificada "AWS (new)" a região é fixada pelo país
  do endereço (Brasil → Ohio, `us-east-2`) e São Paulo não fica disponível;
  liberar exige "ativar recursos avançados", que é irreversível, obriga o
  plano pago, remove o limite de gasto e transforma a conta numa
  organização com várias contas. Alternativas apresentadas: (A) ativar os
  recursos avançados; (B) nova conta pelo cadastro padrão, fechando a
  primeira (nada tinha sido criado nela); (C) ficar em Ohio, descumprindo a
  regra de dados no Brasil. Escolhida pelo responsável: **(B)**. A conta pode
  começar no plano gratuito; o plano pago (sem mensalidade) vem antes do fim
  dos 6 meses ou se o gratuito bloquear algo; o plano de suporte fica no
  Básico.
* Adendo (2026-12-09): ao criar a máquina, a Oracle respondeu "Out of
  capacity" para a Ampere A1 em São Paulo (região com um único
  "availability domain"), também com 1 OCPU e 6 GB. Alternativas
  apresentadas: (A) tentar de novo em outros horários, sem previsão;
  (B) máquina menor e aumentar depois (testada, sem capacidade; 6 GB
  ficaria apertado para aplicação, antivírus e editor); (C) passar a conta
  para "Pay As You Go". Escolhida pelo responsável: **(C)**. Os recursos
  Always Free continuam gratuitos; contas pagas têm prioridade de
  capacidade e deixam de ter máquinas recolhidas por ociosidade (risco
  aceito antes). Riscos aceitos: cobrança no cartão se algo fora do
  gratuito for criado por engano, e não há volta ao modo só gratuito.
  Controle: orçamento mensal com aviso por e-mail na Oracle e conferência
  do selo "Always Free-eligible" em tudo o que for criado.
