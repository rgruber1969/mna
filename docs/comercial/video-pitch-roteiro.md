# Vídeo de apresentação do MNA: roteiro (versão 2, 2026-12-19)

Vídeo único, para todos os públicos: escritórios de advocacia, advisors
independentes e assessorias de M&A. Cerca de **38 segundos** (no máximo 45).
Mensagem central: **segurança e cuidado** com a informação de um deal, numa
plataforma que cobre o deal inteiro.

- **Identidade:** RGRUBER (`docs/marca/rgruber/README.md`).
  - **Cores:** fundo claro predominante, azul `#123E7A` com peso e azul noite `#021B3A` só na abertura e no fechamento.
  - **Tipografia:** Manrope.
  - **Sem degradês.**
- **Formato:** horizontal 16:9 (site, LinkedIn, apresentações) e um corte vertical 9:16 (stories, WhatsApp).
- **Som:** o texto na tela conta a história sozinho, porque a maioria assiste sem som. A narração, na voz do Ricardo, e a trilha são opcionais.
- **Telas:** sempre do sistema real, no tenant fictício "exemplo", com nomes inventados. Nenhum dado de cliente real.

## Cenas

| # | Tempo | Na tela (texto grande) | O que se vê |
|---|---|---|---|
| 1 | 0–3 s | **M&A é assunto sério.** | Fundo azul noite; o símbolo "R" surge discreto |
| 2 | 3–8 s | **Todos no mesmo deal.** | Fundo claro. **Cinco ilustrações** (vendedor, advogado, advisor, auditor, comprador), no estilo plano da marca em azul e cinza, entram uma a uma, cada uma com o nome embaixo, e se ligam a um deal no centro |
| 3 | 8–16 s | **Do teaser ao closing.** | No pé da tela, a linha das 8 etapas do deal vai se acendendo da esquerda para a direita (controle das etapas). Acima, sete cartões surgem a cada ~1 s, cada um com um recorte da tela real: **Teaser · Valuation · E-book · Data room (documentos e versões) · Due diligence · Ofertas · Etapas do deal** |
| 4 | 16–21 s | **Cada um vê somente o que tem permissão.** | Tela do data room: a compradora A vê os documentos dela; os da compradora B aparecem com cadeado |
| 5 | 21–27 s | **Anonimização: nomes de clientes viram códigos.** | Trecho de um documento: o nome do cliente é coberto por uma tarja com o código (ex.: "C00172"), também dentro de uma tabela em imagem |
| 6 | 27–31 s | **Tudo registrado. Auditoria completa.** | Linhas do histórico surgindo: "visualizou", "baixou", "aprovou o envio" |
| 7 | 31–35 s | **Segurança desde a arquitetura.** | Quatro selos em sequência: *criptografia de dados pessoais* · *isolamento por cliente* · *LGPD* · *dois fatores* |
| 8 | 35–38 s | **Plataforma MNA: M&A com segurança.** | Fundo azul noite e logotipo RGRUBER com rgruber.com.br |

Ritmo (`ui-motion`):
- até 6 palavras por texto, com pelo menos 1,2 s de leitura;
- a cena 5 é a exceção: ela tem mais tempo porque o texto é maior;
- um único movimento de destaque por cena;
- o logotipo final entra em cerca de 1 s e fica parado até o fim.

## Narração com os tempos do vídeo (57,3 s, versão de 2026-12-20, aprovada)

Ritmo de leitura: cerca de 2,5 palavras por segundo, com pausa curta entre os slides.

| Slide | Tempo | Texto |
|---|---|---|
| M&A é assunto sério | 0–3 s | M&A é assunto sério. |
| Todos no mesmo deal | 3–11,5 s | Num deal, muita gente trabalha junto, e o MNA atende a todos: a vendedora, o advogado, o advisor, a auditoria e a compradora. |
| Do teaser ao closing | 11,5–29,5 s | Do teaser ao closing, você monta o teaser e o e-book, faz o valuation, organiza o data room, conduz a due diligence e as ofertas. E sabe sempre em que etapa o deal está e qual é o próximo passo. |
| Cada um vê somente o que tem permissão | 29,5–34,6 s | Cada um vê somente o que tem permissão. Uma compradora não enxerga o que é da outra. |
| Anonimização | 34,6–39,7 s | Os nomes dos seus clientes viram códigos, até dentro das imagens. |
| Tudo registrado | 39,7–44,8 s | Quem viu, quem baixou, quem aprovou: fica tudo registrado. |
| Segurança | 44,8–51,8 s | E a segurança vem da base: dados pessoais criptografados, cada escritório isolado, LGPD e login em dois passos. |
| M&A seguro | 51,8–57,3 s | MNA. M&A com segurança. |

## Afirmações e onde se apoiam (só o que o sistema faz hoje)

| Afirmação | Base |
|---|---|
| Teaser, e-book, data room com versões, due diligence (pedidos), ofertas, etapas | Escopo da V1 (`docs/projeto/escopo-v1.md`) |
| Valuation | Item 18 do escopo, real desde 2026-11-29 |
| Cada um vê somente o que tem permissão (compradoras isoladas) | ADR-0013; testes do bloco "Lado comprador" |
| Nomes viram códigos, também em imagens | ADR-0029 (adendo); anonimização aprovada nos testes de 19/12 |
| Auditoria completa | Auditoria de visualizações, downloads e envios (regra inegociável do projeto) |
| Criptografia de dados pessoais | ADR-0007 e ADR-0017 |
| Isolamento por cliente | ADR-0009 (RLS por tenant) |
| LGPD | ADR-0006 |
| Dois fatores | Autenticador e passkey (ADR-0005) |

Não afirmar "dados no Brasil", nenhuma certificação nem número de clientes
sem confirmar antes.

## Próximos passos

1. Aprovar esta versão.
2. Quadro estático de cada cena, incluindo o estilo das cinco ilustrações, para aprovar o visual antes de animar.
3. Capturar as telas no tenant "exemplo".
4. Narração: gravar a voz, se for usar.
5. Prévia animada e, depois de ajustada, o MP4 final (16:9 e 9:16).
