---
status: aceito
date: 2026-12-07
decision-makers: Ricardo Gruber
scope: plataforma
---

# Textos de e-mail editáveis por tenant e remetente com domínio próprio

## Contexto e problema

Os e-mails saem pela plataforma (ADR-0014), com a marca do tenant (ADR-0010)
e textos fixos nos arquivos de mensagens. A tela de e-mails só mostrava a
prévia. O responsável perguntou se o tenant usaria o próprio servidor de
e-mail e se o texto deveria ser editável. Como deixar cada tenant
personalizar os e-mails e o remetente sem quebrar links, regras de sigilo e
a entrega?

## Fatores de decisão

* Nenhum e-mail pode perder o link, o código ou as regras de sigilo (nada de
  conteúdo de documento ou mensagem no e-mail).
* Entregabilidade: e-mail com domínio de terceiro precisa de assinatura
  (DKIM) desse domínio, senão cai no spam ou é recusado.
* White label: o tenant quer aparecer como remetente.
* Pouco suporte: o tenant configura sozinho, com ajuda na tela.

## Alternativas consideradas

Envio:

* (A) Envio pela plataforma, com uma aba informativa (serviço e remetente).
* (B) Remetente com o domínio do tenant, ainda pelo provedor da plataforma
  (o tenant publica os registros DKIM no DNS do domínio).
* (C) Servidor SMTP do próprio tenant.

Textos:

* (A) Fixos.
* (B) Introdução e assinatura editáveis por tenant em cada e-mail; o texto
  principal continua fixo.
* (C) Texto inteiro editável, com tags.

## Decisão

Escolhidas **B nos textos** e **B no envio** (o "Extra" da discussão de
2026-12-07), com ajuda na tela explicando como configurar o DNS. Regras:

1. **Textos:** para cada e-mail do catálogo, o tenant pode gravar uma
   **introdução** (logo depois da saudação) e uma **assinatura** (antes do
   rodapé). Só texto puro (sem HTML; quebras de linha mantidas), até 600 e
   400 caracteres. Assunto, texto principal, botão, link e códigos ficam
   fixos. Vazio = padrão. Só administradores do tenant; auditado sem o texto.
2. A prévia (tela de e-mails e botões "Ver prévia do e-mail") e o envio real
   usam a mesma montagem: o que se vê é o que sai.
3. **Remetente próprio:** o administrador informa domínio, endereço (parte
   antes do @) e nome de exibição. O provedor cadastra o domínio e devolve os
   registros DNS (três CNAME de DKIM; DMARC recomendado se o domínio ainda não
   tiver). Enquanto o provedor não confirma, os e-mails saem pelo remetente
   da plataforma; confirmado, saem como "Nome <endereco@dominio>".
4. Não se aceita domínio de e-mail pessoal (Gmail, Outlook etc.) nem o da
   plataforma. Configurar, verificar e remover pedem "Confirme que é você" e
   vão para a auditoria.
5. O provedor fica atrás de um módulo único (`EMAIL_DOMINIOS`): "simulado"
   no local e na demonstração (registros de exemplo, verificação simulada);
   "ses" na produção.
6. Servidor SMTP do tenant (C) não entra: credenciais de terceiros,
   entrega fora do nosso controle e suporte alto.

### Consequências

* Positivo: e-mails com a cara do escritório (texto e remetente), sem risco
  de apagar o link ou expor dados.
* Positivo: a entrega continua no provedor da plataforma, com DKIM do
  domínio do tenant (passa no DMARC).
* Negativo: cada tenant precisa mexer no DNS do domínio; a ajuda na tela
  orienta, mas pode exigir o técnico de TI dele.
* Pendência: ligar o provedor "ses" pela API do Amazon SES (cadastrar a
  identidade do domínio, ler os tokens DKIM e a situação) antes da produção.
  Até lá, a produção recusa configurar remetente próprio com mensagem clara.

### Confirmação

* Testes: introdução e assinatura aparecem no HTML e no texto puro, sem
  HTML do usuário; e-mail sem personalização não muda; remetente só troca
  depois de verificado; domínio pessoal e da plataforma recusados.
* Revisão: nenhum texto personalizado em log ou auditoria.

## Prós e contras das alternativas

### Envio A. Só informar

* Bom: nada a configurar. Ruim: o tenant não aparece como remetente.

### Envio B. Domínio do tenant no provedor da plataforma

* Bom: white label completo e boa entrega. Ruim: depende do DNS do tenant.

### Envio C. SMTP do tenant

* Bom: o tenant controla tudo. Ruim: guardar credenciais de terceiros,
  falhas de entrega fora do nosso alcance, mais suporte.

### Textos A. Fixos

* Bom: zero risco. Ruim: sem personalização.

### Textos B. Introdução e assinatura

* Bom: personaliza sem tocar no que é crítico. Ruim: esforço médio.

### Textos C. Tudo editável

* Bom: liberdade total. Ruim: risco de apagar o link, expor dados e e-mails
  quebrados; mais suporte.

## Mais informações

* Relacionados: ADR-0010 (white label), ADR-0014 (e-mail), ADR-0007 (dados
  pessoais fora de logs).
