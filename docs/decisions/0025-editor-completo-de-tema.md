---
status: aceito
date: 2026-11-29
decision-makers: Ricardo Gruber
scope: plataforma
---

# Editor completo de tema ("modo avançado"): tokens semânticos com contraste verificado

## Contexto e problema

O ADR-0010 deu a cada tenant poucas cores editáveis (paleta 2 + 1), com os
demais tons derivados automaticamente, e previu a evolução para um editor
completo (alternativa C do ADR-0010). Os tenants querem controlar mais a
aparência, inclusive o tema escuro. Como dar essa liberdade sem permitir
telas ilegíveis nem abrir brechas de segurança?

## Fatores de decisão

* Legibilidade garantida (WCAG AA) em claro e escuro.
* Nenhum código livre enviado pelo tenant (segurança).
* Componentes continuam usando só tokens semânticos (ADR-0010, regra 6).
* Volta fácil ao padrão e prévia antes de salvar.

## Alternativas consideradas

* (A) Modo avançado que edita todos os tokens de cor semânticos,
  separados para claro e escuro, com verificação de contraste, prévia ao
  vivo e "voltar ao padrão".
* (B) CSS livre enviado pelo tenant.
* (C) Catálogo de temas prontos mais ajustes finos.

## Decisão

Alternativa escolhida: **(A)**, porque dá liberdade real mantendo a
legibilidade e sem código livre.

Regras:

1. **Modo simples continua** (paleta 2 + 1 do ADR-0010). O **modo
   avançado** é opcional e parte do resultado do modo simples.
2. **Só tokens semânticos de cor da lista fechada** (fundo, superfície,
   texto, texto discreto, borda, borda de campo, primária e seu texto,
   destaque e seu texto, ação principal e seu texto), **um valor para o
   tema claro e outro para o escuro**. Cores de situação (perigo, aviso,
   sucesso) continuam fixas (adendo de 2026-11-23 do ADR-0010).
3. **Valores aceitos só no formato #RRGGBB**, validados no servidor;
   nenhum CSS livre, nome de classe ou URL.
4. **Contraste verificado ao salvar** nos pares que importam (texto sobre
   fundo e superfície; texto discreto sobre fundo; texto da primária, do
   destaque e da ação sobre a própria cor; borda de campo sobre fundo):
   mínimo 4,5:1 para texto e 3:1 para bordas de campo e para a cor
   secundária (elemento gráfico, como no ADR-0010). Par reprovado
   impede salvar e é apontado na tela.
5. **Prévia ao vivo** de uma tela-amostra antes de salvar; **voltar ao
   padrão** apaga as personalizações avançadas.
6. **Só administradores do tenant**; alterações auditadas.

### Consequências

* Positiva: identidade visual completa por tenant, inclusive no escuro.
* Positiva: nenhuma tela ilegível nem código do tenant rodando.
* Negativa: mais combinações a testar visualmente.

### Confirmação

* Testes da validação de formato e de contraste.
* Revisão: componentes sem cor fixa (lint e revisão já existentes).

## Prós e contras das alternativas

### (A) Tokens semânticos com contraste verificado

* Prós: liberdade com segurança; prévia; volta ao padrão.
* Contras: tela de edição mais trabalhosa.

### (B) CSS livre

* Prós: liberdade total.
* Contras: pode quebrar telas e abrir brecha de segurança; difícil manter.

### (C) Catálogo de temas

* Prós: simples e seguro.
* Contras: pouca liberdade.

## Mais informações

* ADR-0010 (white label): adendo de 2026-11-29 aponta para este ADR.
