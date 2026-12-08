---
status: aceito
date: 2026-12-02
decision-makers: Ricardo Gruber
scope: plataforma
---

# Leitura de imagens e PDFs escaneados com OCR local (Tesseract) em segundo plano

## Contexto e problema

Hoje a aplicação só lê documentos que têm texto "por baixo": PDF gerado por
computador, DOCX, XLSX, CSV e TXT (ADR-0021, ADR-0022). Imagens (PNG, JPG,
WebP) e PDFs escaneados (uma fotografia de cada página) ficam fora: não
aparecem na busca por conteúdo, não servem ao cadastro por documento e não
passam pela detecção de nomes de clientes da anonimização. Como ler o texto
dessas imagens (OCR, reconhecimento óptico de caracteres)?

## Fatores de decisão

* Confidencialidade: os documentos são sigilosos (ADR-0006, ADR-0007); o
  ideal é o arquivo não sair da nossa infraestrutura.
* Custo na demonstração (zero) e previsibilidade em produção.
* Funcionar em ambiente de hospedagem sem binários do sistema e sem
  processo sempre ligado (Vercel, Cloud Run).
* Qualidade suficiente para texto impresso em português; manuscrito é
  secundário.
* A leitura não pode travar o envio nem a tela (é lenta).
* Reaproveitar o que já existe: texto no banco com índice (ADR-0022),
  tarefas em segundo plano (ADR-0015), conferência humana no cadastro
  (ADR-0021).

## Alternativas consideradas

* (A) Tesseract de código aberto rodando no próprio servidor (tesseract.js,
  WASM, idioma português), em segundo plano pelo Inngest, uma vez por
  arquivo, com o resultado guardado.
* (B) AWS Textract (serviço pago da AWS): melhor qualidade, entende tabelas
  e formulários; o arquivo é enviado à AWS.
* (C) Não fazer agora: deixar no backlog.

## Decisão

Alternativa escolhida: "(A) Tesseract local em segundo plano", porque mantém
o arquivo dentro da infraestrutura, não tem custo por página, não depende de
binário do sistema e entrega a leitura de que a busca, o cadastro e a
anonimização precisam. Escolhida pelo responsável em 2026-12-02.

Regras:

1. **Motor:** `tesseract.js` (Tesseract em WebAssembly) com o pacote de
   idioma português vindo do npm (`@tesseract.js-data/por`), lido do disco:
   nenhum download em tempo de execução. Sem binário do sistema.
2. **Quando lê:** imagens (PNG, JPEG, WebP) e PDFs sem camada de texto,
   depois que a versão fica disponível (antivírus ok). PDF com texto nunca
   passa por OCR.
3. **PDF escaneado sem rasterizar:** cada página escaneada é, na prática,
   uma imagem; extraímos a maior imagem de cada página (unpdf) e a lemos,
   preparada com o `sharp` (que já usamos). Página só com desenho vetorial
   e sem imagem, ou escaneada em vários pedaços, não é lida (limitação
   conhecida).
4. **Em segundo plano, uma vez por versão:** o envio dispara um evento só
   com identificadores (ADR-0015); a tarefa lê o arquivo, grava o texto na
   mesma tabela da busca (ADR-0022) e a situação (`pendente`,
   `processando`, `concluido`, `sem_texto`, `falhou`) numa tabela própria
   com `tenant_id` e RLS. Rodar de novo não repete o trabalho. Uma varredura
   a cada 30 minutos retoma o que ficou pendente (evento perdido, Inngest
   fora do ar, tarefa interrompida).
5. **Limites:** até 30 MB por arquivo, 30 páginas por arquivo na tarefa em
   segundo plano, 80 milhões de pixels por imagem, 4 minutos por leitura, no
   máximo 2 leituras ao mesmo tempo. Acima disso o arquivo continua
   disponível, só não entra na busca por conteúdo.
6. **Cadastro por documento:** aceita também imagens e PDFs escaneados. Como
   a pessoa espera na tela, lê na hora só as 8 primeiras páginas; a proposta
   avisa que o texto veio de OCR (pode errar letras e números), e continua
   sempre passando pela conferência antes de gravar. CNPJ e CPF só valem
   com dígito verificador correto, o que filtra boa parte dos erros.
7. **Anonimização:** em imagem e PDF escaneado só **detecta e avisa**. Depois
   do OCR, se o texto cita clientes da anonimização do negócio (exatos ou
   parecidos, pois o OCR erra letras), registra um evento de auditoria (só
   contagens) e notifica quem enviou. O arquivo não é alterado. Gerar a
   imagem anonimizada (cobrir os nomes) fica no backlog.
8. **Sem conteúdo em log, auditoria, evento ou retorno de etapa.** Mensagens
   de erro de bibliotecas não são registradas (podem citar o arquivo).
9. **Qualidade:** serve a texto impresso razoavelmente nítido. Manuscrito,
   foto torta ou de baixa resolução e tabelas complexas terão leitura fraca;
   por isso o OCR nunca decide sozinho (busca é auxiliar; cadastro é
   conferido; anonimização só avisa).

### Consequências

* Positiva: escaneados e imagens passam a ser encontrados na busca por
  conteúdo; cadastro por documento aceita foto do documento.
* Positiva: arquivo não sai da infraestrutura; sem custo por página.
* Positiva: troca futura de motor (ex.: Textract) fica concentrada no
  módulo de OCR, com a mesma entrada e saída.
* Negativa (risco): leitura lenta (de alguns segundos por página) e pesada
  em memória e processador. Em ambiente de hospedagem com função de curta
  duração (Vercel) a tarefa precisa caber no tempo máximo da função; em
  Cloud Run, o contêiner precisa de memória suficiente (recomendado 2 GB) e
  tempo de execução maior. Os limites da regra 5 existem por isso.
* Negativa (risco): qualidade fraca em manuscrito e em imagens ruins;
  número ou nome lido errado pode causar falso "não achou" na busca ou na
  detecção de clientes.
* Negativa: janela entre o envio e o fim da leitura em que uma imagem com
  nome de cliente já está disponível aos participantes; o aviso chega
  depois. Aceito na primeira versão, porque a anonimização de imagens fica
  para depois.
* Negativa: mais uma dependência (`tesseract.js`, WASM e pacote de idioma de
  alguns MB) e configuração para empacotar os arquivos na implantação
  (`serverExternalPackages` e arquivos incluídos no pacote, `next.config.ts`).

### Confirmação

* Testes automáticos com uma imagem fictícia gerada no teste e um PDF
  "escaneado" gerado no teste: leitura real, limite de páginas, idempotência,
  versão não liberada não é lida, varredura de pendentes, aviso de cliente
  citado sem conteúdo na auditoria, busca achando o escaneado.
* Revisão: nenhum log ou evento com o texto lido; eventos só com
  identificadores.
* A verificar na implantação: tempo e memória reais de uma leitura de 30
  páginas no ambiente de hospedagem.

## Prós e contras das alternativas

### (A) Tesseract local em segundo plano

* Prós: sem custo por página; arquivo não sai do servidor; sem binário do
  sistema; resultado guardado e aproveitado em três funções.
* Contras: qualidade média (impresso bom: boa; manuscrito: fraca); lento e
  pesado; exige cuidado com memória e tempo no ambiente de hospedagem.

### (B) AWS Textract

* Prós: qualidade melhor, inclusive tabelas e formulários; sem peso no
  nosso servidor.
* Contras: pago por página; o arquivo, sigiloso, vai à AWS (exige avaliar
  LGPD e o contrato); dependência de conta e credenciais na demonstração.

### (C) Backlog

* Prós: nenhum esforço agora.
* Contras: escaneados e fotos continuam invisíveis para a busca, o cadastro
  e a anonimização, que é uma lacuna frequente em data rooms.

## Mais informações

* Relacionados: ADR-0007 (dados pessoais), ADR-0012 (armazenamento),
  ADR-0015 (tarefas), ADR-0016 (antivírus), ADR-0021 (cadastro por
  documento; adendo), ADR-0022 (busca por conteúdo; adendo).
* Revisitar a alternativa (B) como segundo motor (mesmo módulo) se a
  qualidade do Tesseract não bastar, após avaliar a LGPD do envio à AWS.
* Pendente (backlog): OCR de página
  sem imagem única (PDF vetorial ou escaneado em pedaços), idiomas além do
  português, uso na importação de carta de oferta.
* Adendo (2026-12-07): **arquivos com texto e imagens.** Word, PowerPoint e
  PDF que já têm texto também passam pelo OCR quando têm imagens (ex.:
  tabela colada como imagem); o texto lido das imagens se soma ao do
  arquivo, na busca e no aviso de nomes de clientes. Imagens pequenas
  (menos de 200 × 200 pixels, como logos e ícones) ficam de fora; o PDF
  com texto só vai ao OCR se alguma imagem cobre ao menos 5% de uma página
  (assim a aprovação da liberação ao lado comprador, que espera o OCR, não
  atrasa em todo PDF). Dentro do
  Word e do PowerPoint, além de PNG, JPEG e WebP, o OCR lê TIFF e GIF;
  EMF/WMF (desenhos vetoriais) ainda não. Os Word e PowerPoint enviados
  antes ganham a leitura com `pnpm documentos:indexar`.
* Adendo (2026-12-08): **anonimização em imagens (substitui a regra 7).**
  Escolha do responsável entre (A) tarja automática, (B) só segurar a
  versão e (C) as duas: ficou a **(C)**.
  1. Em negócio com anonimização de clientes, a versão com imagem (foto
     PNG/JPEG/WebP, PDF escaneado, PDF com imagem que cobre ao menos 5% de
     uma página, Word ou PowerPoint com imagem) fica **retida** até quem
     enviou decidir, mesmo que nenhum nome seja encontrado: o OCR erra
     letras, então a conferência é sempre da pessoa.
  2. O OCR lê as imagens com a **posição de cada palavra** e propõe uma
     **tarja branca com o código** sobre cada nome exato; trechos parecidos
     só recebem a tarja se a pessoa marcar. A proposta (posições, códigos e
     trechos) fica guardada com a leitura da versão, com a mesma proteção
     do texto (RLS, nunca em log); o texto só vai para a busca depois da
     decisão.
  3. A decisão espera a leitura terminar (aviso no sino quando fica
     pronta). "Ver prévia" baixa o arquivo como vai ficar (auditado).
  4. A tarja é pintada nos **pixels** da imagem; a imagem original sai do
     arquivo (no PDF, o objeto da imagem é trocado por um JPEG novo em
     todas as páginas que o usam; no Word/PowerPoint, o arquivo da imagem
     dentro do pacote, no mesmo formato). Se não for possível localizar a
     imagem com segurança, recusa em vez de liberar. O original fica
     guardado à parte, com o acesso restrito de sempre.
  5. PDF: até 30 páginas e até 4 imagens por página (as maiores); imagens
     menores que 200 × 200 pixels ficam de fora.
  6. Depois de liberado, o arquivo final é lido de novo (busca e
     conferência): se a pessoa trocou os nomes e algum ainda aparecer, ela
     recebe o aviso; se manteve o original, não há novo aviso.
  7. Quem enviou pode sempre manter o original (decisão registrada na
     auditoria, como no texto).
