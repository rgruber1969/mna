---
status: aceito
date: 2026-11-30
decision-makers: Ricardo Gruber
scope: plataforma
---

# OAuth no servidor MCP pelo próprio Better Auth

## Contexto e problema

O servidor MCP da aplicação aceita só chave de API, o que serve ao Claude
Code e ao Claude Desktop. O claude.ai (web), o ChatGPT e o modo de voz do
app do Claude conectam servidores MCP remotos por OAuth: a pessoa entra com
o próprio login e autoriza o acesso. Como oferecer OAuth sem custo e sem
tirar os dados de login do nosso banco?

## Fatores de decisão

* Gratuito; dados de login no nosso banco (ADR-0005).
* O agente de IA nunca vê mais do que o usuário (premissa de arquitetura).
* Mesmas permissões, auditoria e regra de 2FA das telas.
* Revogação simples pelo usuário e pelo administrador.

## Alternativas consideradas

* (A) Plugin de servidor OAuth do próprio Better Auth.
* (B) Serviço externo pago (Auth0, WorkOS ou similar).
* (C) Adiar e manter só a chave de API.

## Decisão

Alternativa escolhida: **(A) Better Auth**, porque é gratuito, usa a
autenticação que já temos e mantém tudo no nosso banco.

Regras:

1. **Servidor OAuth no Better Auth** (fluxo de autorização com PKCE e
   registro dinâmico de clientes, como o MCP pede), no endereço de cada
   tenant; o token vale só naquele tenant.
2. **Tela de consentimento** mostra quem pede o acesso, que é só leitura e
   em nome de quem; a pessoa precisa estar logada (com 2FA quando exigido).
3. **O token age como o usuário que autorizou:** mesmas permissões, mesmo
   sigilo entre lados e compradoras; nada de escrita (MCP só leitura).
4. **Chave de API continua valendo** para integrações e para o Claude Code
   e o Claude Desktop.
5. **Revogação:** o usuário vê e revoga as conexões autorizadas nas
   preferências da conta; o administrador vê e revoga as do tenant.
6. **Auditoria** de autorização, uso de ferramenta (como hoje) e revogação.
7. **Voz:** o modo de voz do app do Claude passa a funcionar pelo mesmo
   conector, sem código de voz na aplicação.

### Consequências

* Positiva: conexão pelo claude.ai, pelo ChatGPT e por voz, sem custo.
* Negativa: mais uma superfície de autenticação para manter e testar.

### Confirmação

* Testes do fluxo de autorização, do token por tenant, da recusa sem login
  e da revogação; auditoria dos eventos.

## Prós e contras das alternativas

### (A) Better Auth

* Prós: gratuito; dados no nosso banco; mesma sessão e 2FA.
* Contras: nós mantemos a configuração e a tela de consentimento.

### (B) Serviço externo

* Prós: menos código.
* Contras: custo mensal; login fora do nosso banco.

### (C) Adiar

* Prós: nada a fazer agora.
* Contras: sem claude.ai, ChatGPT e voz.

## Mais informações

* ADR-0005 (Better Auth), decisão menor "MCP" em decisoes-menores.md.
