---
status: aceito
date: 2026-12-08
decision-makers: Ricardo Gruber
scope: plataforma
---

# Lista de IPs opcional por tenant, com marcação por perfil

## Contexto e problema

Uma senha vazada basta, hoje, para entrar na conta de quem não tem segundo
fator obrigatório. Alguns tenants querem uma camada extra: a equipe interna
só usar o sistema a partir da rede do escritório (ou da VPN), enquanto
pessoas de fora (compradores, assessores, convidados) continuam entrando de
qualquer lugar. Como dizer quem fica preso à rede do escritório?

## Fatores de decisão

* Seguir o princípio de que as permissões vêm do perfil (ADR-0013).
* Ser opcional por tenant: sem configuração, nada muda.
* Não permitir que um administrador se tranque para fora por engano.
* Valer igualmente para telas, API e MCP.

## Alternativas consideradas

* (A) Marcação por perfil: cada perfil do tenant marca "só entra pela rede
  do escritório".
* (B) Marcação por usuário, como a alçada da liberação ao lado comprador.
* (C) Sem lista de IPs: só passkey ou autenticador obrigatório para todos.

## Decisão

Alternativa escolhida: "(A) Marcação por perfil", porque segue o princípio
de que as permissões vêm do perfil, é fácil de auditar (basta olhar os
perfis) e separa naturalmente a equipe interna das pessoas de fora.

Regras:

1. Cada tenant pode cadastrar, nas Configurações, uma lista de endereços IP
   e faixas (IPv4 ou IPv6, com ou sem `/prefixo`), cada um com uma
   descrição (ex.: "Escritório", "VPN"). Até 50 itens; faixas muito largas
   (prefixo menor que /8 em IPv4 ou /16 em IPv6) são recusadas.
2. Cada perfil do tenant (camada tenant) pode ser marcado "só entra pela
   rede do escritório". Quem tem algum perfil marcado só usa o tenant a
   partir de um endereço da lista.
3. **Sem lista cadastrada, a marcação não tem efeito**: nada muda.
4. Vale para sessões (todas as telas), chaves de API e tokens do MCP. Fora
   da rede, a tela mostra um aviso com o endereço da própria pessoa e o
   botão "Sair"; API e MCP recusam como credencial inválida. O login em si
   não é bloqueado (o bloqueio é no uso do tenant).
5. Endereço desconhecido (sem IP no pedido) conta como fora da rede.
6. O IP vem do proxy da hospedagem (cabeçalhos definidos por ele, que o
   cliente não falsifica). Em ambientes sem esse proxy, o cabeçalho pode ser
   forjado; a regra é uma camada extra, não substitui senha e segundo fator.
7. Quem salva a lista, ou marca um perfil, precisa ser administrador e
   passar pelo "Confirme que é você". O sistema **não deixa salvar** uma
   lista ou uma marcação que tire de dentro quem está salvando (quando essa
   pessoa tem um perfil marcado e o endereço dela não está na lista).
8. A administração da plataforma pode **limpar a lista** de um tenant pelo
   console (socorro quando ninguém consegue entrar).
9. Auditoria: lista alterada (só a quantidade de itens), marcação do perfil,
   lista limpa pelo console e acesso bloqueado fora da rede (no máximo um
   evento por pessoa por hora, sem o endereço IP, que pode ser dado
   pessoal).
10. Passkey ou autenticador obrigatório para todos fica para decisão
    posterior (backlog).

### Consequências

* Positiva: senha vazada da equipe interna não basta fora do escritório.
* Positiva: configuração opcional e visível nos perfis; pessoas de fora não
  são afetadas.
* Negativa: quem trabalha em trânsito precisa de VPN do escritório.
* Negativa: IP de escritório que muda (internet sem IP fixo) tranca a
  equipe até a lista ser atualizada; o socorro é o console.
* Risco aceito: fora da hospedagem com proxy confiável, o IP pode ser
  forjado; por isso a regra é só uma camada a mais.

### Confirmação

Testes automáticos da camada de serviços: endereço dentro e fora da lista
(IPv4, IPv6, faixas e o formato `::ffff:`), sem lista nada muda, perfil sem
marcação não é afetado, recusa de lista ou marcação que tranque quem salva,
limpeza pelo console, chave de API recusada fora da rede. Roteiro de testes
manuais (bloco 1).

## Prós e contras das alternativas

### (A) Marcação por perfil

* Prós: segue o modelo de permissões; um lugar só para olhar; separa equipe
  interna de pessoas de fora.
* Contras: quem precisa de exceção pontual precisa de outro perfil.

### (B) Marcação por usuário

* Prós: exceções individuais simples.
* Contras: mais uma exceção ao perfil; fácil esquecer alguém novo da equipe.

### (C) Sem lista, só segundo fator obrigatório para todos

* Prós: protege também quem está fora da rede; nada a manter.
* Contras: não atende ao pedido de restringir a equipe interna à rede do
  escritório; continua possível como decisão separada.

## Mais informações

* ADR-0013 (permissões por perfil), ADR-0006 (baseline de segurança),
  ADR-0019 (identidade e vínculo por tenant), ADR-0028 (OAuth no MCP).
* Revisitar se a hospedagem mudar (origem do IP) ou se o segundo fator
  obrigatório para todos for decidido.
