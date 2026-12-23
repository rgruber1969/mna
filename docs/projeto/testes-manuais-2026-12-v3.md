# Roteiro de testes manuais (dezembro de 2026, versão 5 de 16/12)

Antes de começar:

- Serviços: `docker compose up -d` (com o Docker Desktop aberto). Aplicação: `pnpm.cmd dev` numa aba própria do terminal.
- Lado vendedor: seu usuário em `bt.localhost:3000`. Lado comprador e usuário comum: usuários fictícios (ex.: `comprador-a@teste.com.br`, `vendedor@teste.com.br`) numa janela InPrivate, com "Modo desenvolvimento: entrar só com e-mail" (troque o e-mail que vem preenchido).
- E-mails chegam no Mailpit (`http://localhost:8025`).
- Nos escritórios que já existem (BT e "exemplo"), marque à mão em **Usuários e acesso → Perfis** as ações novas dos perfis (ex.: "Documentos × enviar para fora" e "Empresas e pessoas × atender titular (LGPD)").
- Marque ☑ o que passou; anote o que falhou, com print.

Versão limpa de 2026-12-16: só o que falta testar, com os blocos renumerados. Os itens aprovados ficam em `testes-manuais-2026-12-v1.md` (inclusive o bloco 4 da versão anterior, Mensagens e e-mails, concluído em 16/12).

Nenhum teste pendente neste roteiro em 2026-12-23: todos os itens estão
aprovados em `testes-manuais-2026-12-v1.md`.
