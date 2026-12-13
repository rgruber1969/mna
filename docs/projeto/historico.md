# Novidades do sistema

Esta lista mostra as funcionalidades entregues no sistema, da mais nova para a mais antiga. Ela é atualizada a cada entrega.

## 2026-12-12

- [Cadastro por documento] Leitura local melhor de fotos e scans de documentos: com leitura fraca, a imagem é lida de novo com o contraste nivelado (fundo verde do RG, sombra e reflexo), ampliada quando pequena e em preto e branco; scan com as duas faces lado a lado é lido face a face; a zona de leitura por máquina do passaporte e do visto ("P<…<<<") é lida de novo recortada, e a data é corrigida pelo dígito verificador.
- [Templates] Gerar documento que preencha CPF pede "Confirme que é você".
- [Templates] No modo genérico (e para completar o registro de base), o contrato reconhece contratante e contratada pelos rótulos e o endereço completo pelo contexto: "Km 120", "10º andar", bairro sem a palavra "bairro" e "Cidade/UF"; o endereço de quem é "residente e domiciliado" vai para o representante.
- [Documentos] Versão do data room e arquivo do contrato com CPF mostram o selo "Restrito a quem gerou".
- [Contratos] Cada versão dos arquivos do contrato pode ser excluída por quem tem permissão de excluir o contrato (o arquivo restrito, só por quem o gerou), com "Confirme que é você".
- [Cadastro por documento] CPF e CNPJ lidos por OCR com espaço ao redor do ponto, barra ou traço ("123. 456.789-09") passam a ser achados; em formulários (ex.: documento de veículo), o nome logo após "NOME" é o escolhido e sobras como "*****" lidas como letras são descartadas.
- [Cadastro por documento] Pessoa já cadastrada pode ser marcada para o documento ser guardado nela (nada é criado); sem nada marcado, o sistema avisa em vez de concluir sem fazer nada.
- [Pessoas] O campo RG virou "Documento de identidade", com a escolha RG ou CNH (número criptografado, órgão emissor e UF); a revisão de template também acha o número da CNH para apagar.
- [Templates] Novas tags dos sócios da compradora escolhida (ou a da oferta) nos templates de Negócio e Oferta.
- [Templates] Na análise, "Cidade/UF" e "Cidade - UF" viram tags separadas de cidade e UF.
- [Templates] Modelo vindo de PDF (uma linha por parágrafo) é analisado por frase: endereço e partes quebrados em várias linhas são reconhecidos.
- [Cadastro por documento] Foto com o texto de lado (ex.: carteira de identidade) é lida de novo girada quando a leitura sai fraca; os botões "Ler documento" e "Ler com IA" mostram "Lendo…" na hora; a mensagem de nada encontrado orienta sobre o lado e a foto.
- [Cadastro por documento] Lê RG, CNH e passaporte (ou visto) mesmo sem CPF e propõe a pessoa com nome, número do documento (mostrado mascarado), órgão, UF, nascimento e nacionalidade; fichas com o campo "Nome" também propõem a pessoa (com nascimento, e-mail e telefone, se houver). PDF e Word com imagens passam sempre pela leitura de imagem (ex.: CNH digital, cujo texto é só o aviso de assinatura no rodapé). A categoria do anexo já vem sugerida (RG, CNH ou outro).
- [Cadastro por documento] Nova opção "Ler a imagem com IA" para fotos e scans de documentos de identidade (imagem ou PDF de até 2 páginas): só com a chave "Leitura de imagem por IA" ligada pelo administrador em Configurações → APIs e IA (depende do contrato com o provedor, marcado pela RGRUBER); a cada uso, um aviso explica que a imagem vai inteira, com CPF, RG e foto, para fora do Brasil, e pede confirmação. O resultado volta para a mesma conferência; a leitura local continua sendo a padrão.
- [Cadastro por documento] Pessoa já cadastrada tem os campos vazios completados com o que foi lido do documento (nada que já existe é trocado); o mesmo arquivo não é anexado duas vezes ao mesmo cadastro; a conferência mostra o nome da pessoa já cadastrada.
- [Cadastro por documento] Barra e contador de segundos enquanto lê; arquivo acima de 10 MB avisado antes de enviar; "Pessoa cadastrada" / "Empresa cadastrada" no resultado; aviso de nada marcado perto do botão; a tela volta limpa ao ser reaberta; o "?" ao lado dos botões explica a diferença entre as três leituras; o balão de ajuda não quebra mais a página quando fica dentro de um parágrafo.
- [Cadastro por documento] Botão "Completar dados com documento" na pessoa e na empresa: a leitura abre já ligada ao cadastro, completa só os campos vazios e guarda o documento nele; o resultado diz "Pessoa cadastrada" ou "Pessoa atualizada" e tem o botão "Abrir o cadastro"; o aviso de leitura parcial diz quantas páginas o documento tem e o limite de 8.
- [Telas] Avisos de erro e de sucesso com cor de fundo, para mais destaque.
- [Cadastro por documento] A conferência deixa claro que só o CNPJ saiu do documento e que razão social, endereço e sócios vêm da consulta à Receita; o botão de cadastrar não mostra mais "Cadastrando…" durante uma nova leitura.
- [Empresas] "Consultar sócios na Receita" virou botão e guarda o resultado da consulta como anexo da empresa (PDF "Consulta à Receita (sócios)", com dados cadastrais, endereço, quadro de sócios, fonte e data); a mesma consulta no mesmo dia não gera anexo repetido.

## 2026-12-11

- [Acesso] Ao criar senha, um medidor com barrinhas mostra a força e dá dicas; no "Esqueci minha senha", a senha nova precisa ser diferente da atual.
- [Acesso] O administrador pode fazer o tour guiado abrir de novo no próximo acesso de uma pessoa (tela do usuário).
- [Acesso] Quem só acompanha a auditoria vê o item "Auditoria" no menu, no lugar de "Usuários e acesso".
- [Console] A tela de segurança do console explica a política de senhas.

## 2026-12-09

- [Console] A página de documentação do console ganhou a aba "Contas da produção v0", com as escolhas e o passo a passo de cada conta aberta para publicar o sistema.

## 2026-12-08

- [Console] A administração da plataforma consulta no console, numa página só, as decisões, versões, novidades, pendências e procedimentos do sistema, com a situação das rotinas de cópia e segurança.
- [Acesso] Um tour guiado apresenta o sistema na primeira vez que a pessoa entra.
- [Data room] Itens de um pedido de documentos podem ser incluídos no envio para fora por link.
- [Data room] A liberação do e-book e do OnePager ao lado comprador segue as mesmas regras de aprovação dos documentos.
- [Busca] A busca por assunto ficou mais precisa, com um modelo de linguagem mais completo, ainda calculado dentro do próprio servidor.
- [Segurança] O escritório pode cadastrar os endereços de internet da sua rede e marcar perfis que só entram a partir dela.
- [Documentos] A anonimização passa a cobrir imagens e PDFs escaneados: o sistema propõe uma tarja com código e quem enviou confere.
- [E-mail] Os e-mails saem por um servidor de envio autenticado e com conexão protegida.
- [Segurança] As chaves que protegem os dados pessoais ficam guardadas num cofre da AWS no Brasil, fora do servidor.
- [Segurança] Todos os arquivos enviados passam por um antivírus de verdade no ambiente de produção.
- [Produção] Uma cópia diária e criptografada do banco de dados fica guardada na AWS no Brasil.
- [Produção] Ambiente de produção montado com endereço seguro (HTTPS) automático, antivírus, editor de Word e cópia do banco.
- [Console] O console mostra o saldo disponível da IA.

## 2026-12-07

- [Documentos] A leitura de imagens (OCR) passa a ler também as imagens dentro de arquivos Word, PowerPoint e PDF.
- [IA] O consumo da IA pode ser detalhado por pessoa nas configurações.
- [Console] O console ganhou menu lateral e permite definir exceções de uso da IA por escritório.
- [Segurança] O tempo de validade do "Confirme que é você" pode ser ajustado em Prazos, de 1 a 15 minutos.
- [Negócios] O histórico do negócio mostra os nomes e os detalhes de cada ação.
- [E-mail] Todos os e-mails do sistema ficam reunidos numa aba própria, com prévia antes de enviar.
- [E-mail] Cada escritório define a introdução e a assinatura dos e-mails e pode usar o próprio domínio como remetente.
- [Segurança] O login é bloqueado após 5 senhas erradas em 15 minutos.
- [Acesso] A tela explica o que fazer com a senha bloqueada, e trocar a senha libera o acesso na hora.
- [Data room] Quando um documento fica visível para a pessoa, ela recebe aviso no sino e um e-mail agrupado.
- [Data room] Liberar documento ao lado comprador pode exigir aprovação simples ou dupla, com checagem antes de liberar.
- [Data room] Quem aprova um envio para fora também é avisado por e-mail.

## 2026-12-03

- [IA] A IA pode ler documentos para preencher cadastros, com CPF, RG e outros identificadores escondidos; a proposta é sempre conferida.
- [Console] A administração configura no console o modelo de IA e o limite de uso de cada escritório e acompanha o consumo.
- [Busca] Nova busca por assunto: encontra documentos pelo sentido do texto, não só pela palavra; dá para buscar por palavra, por assunto ou pelos dois.

## 2026-12-02

- [Empresas e pessoas] O cadastro a partir de documento passa a ler arquivos Word, imagens e PDFs escaneados.
- [Documentos] Imagens e PDFs escaneados são lidos em segundo plano e passam a ser encontrados pela busca.
- [Segurança] Os detalhes dos eventos da auditoria mostram nomes legíveis.
- [Contratos] Lançamento das apurações mensais dos honorários variáveis.
- [Contratos] Arquivos do contrato podem ter acesso restrito, e o CPF nos modelos de contrato só aparece para quem pode ver dado sensível.
- [Documentos] Documentos gerados de modelo mostram o selo "Gerado do template" com o nome do modelo.
- [Documentos] Modelos de documento ligados às etapas podem ser gerados direto na etapa, com endereço de sócios, signatários e representantes.
- [Data room] Envio de documentos para fora por link com prazo, aprovação interna e código enviado por e-mail a quem recebe.
- [Segurança] Pedidos de titulares de dados pessoais (LGPD) são registrados e atendidos com a anonimização do cadastro.
- [Segurança] Operações sensíveis pedem para a pessoa confirmar que é ela antes de continuar.

## 2026-12-01

- [Acesso] O convite pode ser aceito entrando com a conta Google ou Microsoft.
- [Configurações] Guia para o administrador do escritório configurar o login com Google e Microsoft.
- [Console] Página do console com a parte técnica do login com Google e Microsoft.
- [Valuation] Remover valuation com confirmação, pesos na aba Métodos e ajuda sobre beta e prêmios.
- [Segurança] Reforço do sigilo entre compradoras: documentos, tarefas e pessoas de uma compradora não aparecem para as outras.
- [Segurança] O lado comprador não vê dados internos do negócio e vê "Lado vendedor" no lugar dos nomes do vendedor.
- [Segurança] Reforços de proteção: limite de tentativas no login e nos links por e-mail, arquivos compactados conferidos e páginas mais protegidas.
- [Data room] O e-book é liberado separadamente para cada compradora.
- [IA] Consumo da IA acompanhado por escritório, com limite diário e um ícone nas telas que mostra os usos restantes.
- [IA] Botão "Gerar com IA" propõe o texto do OnePager teaser usando apelidos no lugar dos nomes, sempre com confirmação.
- [IA] O "Pergunte ao sistema" responde primeiro sem IA, e a IA só é usada ao clicar em "Melhorar resposta com IA".

## 2026-11-30

- [Acesso] Login com Google e Microsoft para quem já tem acesso ao sistema.
- [Integrações] Assistentes de IA autorizados pelo usuário podem consultar o sistema, só para leitura e só o que ele já vê, com lista de conexões autorizadas.
- [Negócios] A oferta registra os termos da carta: exclusividade, não concorrência, confidencialidade, validade, retenção, earn-out e testemunhas.
- [Negócios] Oferta pode ser importada da carta em Word ou PDF, com campos preenchidos para conferência e a carta guardada no data room.
- [Documentos] Modelos de documento também para ofertas, gerados em PDF ou Word, e qualquer documento enviado pode virar modelo.
- [Documentos] Qualquer arquivo Word do data room pode ser convertido em PDF como nova versão, e arquivos do contrato podem ser editados no navegador.
- [Documentos] Nova versão do e-book a partir de modelo, e OnePager gerado automaticamente a partir do e-book.
- [Valuation] Pesos padrão 40/30/30 com abas por método, e o custo de capital sugere beta do setor e prêmios de uma tabela de referência.
- [Console] Tela de referências de mercado (beta por setor e prêmios, com data e fonte).
- [Data room] O envio de documento já sugere as permissões usadas no último envio do negócio, com filtro por etapa e ordenação.
- [Empresas e pessoas] Nova pessoa direto da tela da empresa, já vinculada, e nova empresa direto da oferta, do negócio e do contrato.
- [Mensagens] Mensagens podem ser enviadas também por e-mail, com permissão própria.
- [Configurações] Logo do escritório em formato vetorial (SVG), com versão em imagem para os e-mails.
- [Configurações] Ícone "Próximas versões" mostra, em cada tela, o que está previsto para o futuro.
- [Configurações] A tela Sobre ganhou termos de uso, privacidade e a lista de componentes de código aberto.

## 2026-11-29

- [Documentos] Anonimização: nomes e CNPJs de clientes são trocados por códigos em Word, Excel, PowerPoint, PDF e texto, com revisão de quem enviou.
- [Documentos] Cadastro de clientes para anonimização por escritório, com importação de planilha e filtro por grupo econômico.
- [Valuation] Valuations completos: custo de capital por componentes, ponte até o valor do equity, visão do comprador, versões, aprovação, PDF e Excel.
- [Valuation] Taxa livre de risco buscada no Banco Central, e planilha-modelo para baixar e importar os números.
- [Documentos] E-book e OnePager montados no sistema por seções, com logo e cor do escritório, em PDF, PowerPoint ou página web com link privado.
- [Documentos] Edição de arquivos Word direto no navegador; ao salvar, uma nova versão é criada no data room.
- [Documentos] Modelos de documento: o sistema propõe os campos a preencher, escreve valores por extenso e gera o documento no negócio ou no contrato.
- [Data room] Prazo para excluir uma versão de documento configurável (padrão 24 horas).
- [Integrações] Assistentes como Claude ou ChatGPT podem consultar o sistema com chave de acesso, só para leitura, com guia de conexão.
- [Integrações] Assinatura eletrônica pela ZapSign, com escolha dos signatários entre as pessoas do negócio e acompanhamento das assinaturas.
- [IA] O "Pergunte ao sistema" pode usar IA externa, com apelidos no lugar dos nomes, ligada por escritório nas configurações.
- [Busca] O atalho Ctrl K também encontra negócios, empresas e pessoas, só entre o que a pessoa pode ver.
- [Mensagens] Busca no texto das mensagens, só nas conversas que a pessoa vê.
- [Negócios] Notas internas no negócio, vistas só pelo lado de quem criou, com restrição opcional a pessoas escolhidas.
- [Configurações] Editor completo de tema: todas as cores do modo claro e escuro, com prévia e verificação de contraste.

## 2026-11-27

- [Tarefas] Quadro de tarefas gerais do escritório, fora dos negócios, com colunas A fazer, Em andamento, Aguardando terceiros e Concluído.
- [Integrações] Guia "Como usar a integração" e página de referência com exemplos prontos para outros sistemas do escritório.

## 2026-11-26

- [Acesso] "Esqueci minha senha" com link por e-mail válido por 15 minutos e de uso único.
- [Configurações] Tela "Sobre" com versão, segurança e funcionalidades do sistema.
- [Segurança] Foto da conta e logos do escritório passam por antivírus, e a entrada com rosto, digital ou PIN é explicada nas telas.
- [Negócios] Valores em reais com máscara nas ofertas e no valor estimado do negócio.
- [Configurações] Lançador de módulos no cabeçalho para ir direto aos módulos permitidos.
- [Data room] Pedidos de documentos em qualquer etapa e para compradora sem NDA, só com categorias liberadas e aprovação do coordenador do negócio.

## 2026-11-25

- [Busca] "Pergunte ao sistema" na tela principal: perguntas sobre atrasos, tarefas, documentos, pedidos e ofertas respondidas com links.

## 2026-11-24

- [Negócios] Resumo do negócio com próximo passo, valor estimado, funil e fotos das pessoas envolvidas.
- [Negócios] Inclusão rápida de empresa e pessoa no negócio, sem sair da tela.
- [Negócios] As etapas abrem na linha do tempo, e o diagrama mostra as subetapas com as datas realizadas ou previstas.
- [Negócios] Funil de compradoras no estilo do quadro, com coluna de preparação dos teasers, atalhos e tela cheia.
- [Configurações] Prazo para avisar de compradora parada no funil configurável (padrão 30 dias).
- [Documentos] Versões do e-book e do OnePager guardadas no data room, com envio do PDF, visualização na tela e download.

## 2026-11-23

- [Configurações] Paleta de cores com uma cor de destaque por escritório e cores fixas para as situações.
- [Negócios] Tela principal com semáforo dos prazos, progresso dos negócios e a lista "Precisa de você".
- [Configurações] Dias de antecedência do alerta amarelo dos prazos configuráveis.
- [Negócios] Quadro de negócios com totais da carteira, filtros rápidos, semáforo nos cartões e mover com opção de desfazer.
- [Busca] Paleta de comandos (Ctrl K) para encontrar telas e ações rapidamente.
- [Negócios] Etapas do escritório e do negócio podem ser reordenadas arrastando.
- [Negócios] Vista em diagrama das etapas do negócio, mostrando as dependências.
- [Negócios] Tela do negócio organizada em abas laterais por grupo, como no painel do quadro.
- [Negócios] Parcelas da oferta em data fixa ou em meses após o fechamento, com valor presente pela previsão de fechamento.
- [Contratos] Cadastro do contrato em abas (partes, vigência, honorários, pagamento e acesso).
- [Data room] Pedidos de documentos com rodadas, itens por assunto, situação por período, importação de planilha e conversa por item.
- [Segurança] Tela de auditoria com busca, filtros e eventos em linguagem simples; o tempo de guarda é definido por escritório.
- [Acesso] Usuários, Perfis e Auditoria reunidos num só item do menu.

## 2026-11-22

- [Busca] Busca de documentos por nome e conteúdo, geral ou por negócio, só no que a pessoa pode ver.
- [Documentos] Versões dos documentos em árvore, com edição de título, categoria e comentário.
- [Documentos] Baixar vários documentos de uma vez num arquivo compactado.
- [Tarefas] Página "Minhas tarefas" e atalhos na tela inicial.
- [Mensagens] Resumos automáticos, sem IA, das mensagens não lidas e do histórico de cada documento.
- [Mensagens] Anexos nas mensagens, conferidos por antivírus, que podem virar documento do negócio.
- [Contratos] Contratos de serviço com várias partes, retainer descontado do success fee, arquivos em versões e envio ao financeiro.
- [Negócios] Ofertas recebidas com rodadas, contraproposta, parcelas, rateio entre vendedoras, sigilo entre compradoras e comparação a valor presente.
- [Integrações] Outros sistemas do escritório podem consultar e cadastrar dados por uma integração com chave de acesso.
- [Configurações] Menu lateral no tema oposto ao da tela e tamanho do texto definido por escritório.

## 2026-11-20

- [Negócios] O painel do cartão no quadro ganhou aba de mensagens e totais de tarefas abertas e documentos.
- [Mensagens] Sugestões de pessoas ao digitar @ para mencionar alguém.

## 2026-11-19

- [Negócios] Cadastro de negócios com empresas, participantes e permissões de acordo com a participação de cada pessoa.
- [Negócios] Funil das compradoras em quadro, com situação, exclusividade, avisos de prazo e histórico.
- [Negócios] Etapas padrão e etapas do negócio, com dependência entre elas e linha do tempo.
- [Negócios] Quadro de negócios por etapa, com cartões que se movem e painel lateral com documentos, tarefas e mensagens.
- [Negócios] Tela principal com números, meus negócios, alertas, prazos e negócios por etapa.
- [Acesso] Perfis de negócio por função, e a equipe da compradora vê o negócio como a compradora para quem trabalha.
- [Data room] Data room do negócio com versões, lista de quem vê cada versão, envio de vários arquivos e visualização sem baixar.
- [Tarefas] Tarefas do negócio com responsáveis, checklist, documentos ligados e lembretes de prazo.
- [Mensagens] Conversas no negócio, nas etapas, nos documentos e nas tarefas, com canais por lado, menções e resumo por e-mail.
- [Empresas e pessoas] Cadastro de empresas e pessoas a partir de documento, com consulta à Receita e aviso de empresa parecida.
- [Empresas e pessoas] Anexos criptografados com prévia sem baixar, dados bancários e telas organizadas em abas.
- [Empresas e pessoas] Empresa sócia de outra empresa e sócios e administradores trazidos do quadro da Receita.

## 2026-11-18

- [Acesso] Perfis do escritório com permissões por menu e ação, perfis padrão e um perfil por usuário.
- [Acesso] Verificação em duas etapas marcada por padrão nos convites e exigida conforme o perfil.
- [Empresas e pessoas] Cadastro de empresas, grupos, pessoas e vínculos, com situação de acesso e atalho para convidar.
- [Configurações] Identidade visual do escritório: nome, logos, ícone, cores e fonte.
- [Configurações] Foto do usuário com zoom e enquadramento, exibida no topo da tela.
- [Configurações] Novo layout com menu lateral (grupos, busca e favoritos), modo escuro e notificações.
- [Segurança] Dados pessoais criptografados campo a campo, com uma chave própria para cada escritório.

## 2026-11-17

- [Acesso] Entrada com senha e verificação em duas etapas, por link mágico no e-mail ou com rosto, digital ou PIN do aparelho.
- [Acesso] Usuários e convites do escritório, com códigos de recuperação da verificação em duas etapas.
- [Console] Console da administração para criar, renomear e suspender escritórios e gerenciar a equipe interna.
