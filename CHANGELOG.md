# Changelog

Versionamento semântico (`MAJOR.MINOR.PATCH`). Enquanto o app estiver em Alpha, as versões levam o
sufixo `-alpha.N` (ex.: `0.3.0-alpha.2`). A seção de cada versão vira as notas da release no
GitHub e o texto mostrado no app ao oferecer a atualização. Escreva para quem usa o app.

## [Unreleased]

## [0.5.0-alpha.5] - 2026-12-15

### Novidades
- **DLCs do Rock Band 1 a 4:** 2.900 músicas baixáveis entram nas Carreiras de jogos, pacote por pacote, como nos outros jogos. Cada Rock Band mostra a DLC lançada enquanto era o jogo mais recente: Rock Band (207), Rock Band 2 (934), Rock Band 3 (665) e Rock Band 4 (1.094). Marque **Incluir DLCs** e escolha os pacotes; elas entram como capítulos à parte, um por ano.

### Correções
- Criar uma carreira de jogo com muitas músicas ficou bem mais rápido (uma campanha com mil DLCs levava quase 2 segundos; agora leva menos de um décimo de segundo).

## [0.5.0-alpha.4] - 2026-12-15

### Novidades
- **Apoiar o desenvolvimento:** nova opção no fim do menu, com o link e um QR code para o GitHub Sponsors. É só uma forma voluntária de apoio: o app continua totalmente gratuito, e nada depende de contribuição.

## [0.5.0-alpha.3] - 2026-12-15

### Mudanças
- Com a busca de charts desligada (o padrão), o atalho **"Baixar as N que faltam…"** não aparece mais. Nenhum botão de download aparece enquanto você não ativar a busca em **Configurações › Fontes de charts**.

## [0.5.0-alpha.2] - 2026-12-13

### Novidades
- **DLCs nas Carreiras de jogos:** GH2, GH3, World Tour, GH5, Warriors of Rock, Band Hero e The Beatles: Rock Band mostram as músicas baixáveis de cada pacote e quantas você tem. Marque **Incluir DLCs** para que elas entrem na campanha como capítulos à parte, um por ano de lançamento, liberados desde o início ou depois de terminar a carreira. Você escolhe os pacotes.
- Selo **DLC** nos jogos que têm músicas baixáveis documentadas.
- **songs.json acompanhado:** o app lembra o arquivo importado e recarrega a biblioteca sozinho quando ele muda (ao abrir o app, ao voltar para a janela e enquanto ela está aberta). Basta fazer o Export Songs no YARG salvando por cima do mesmo arquivo. Na Biblioteca dá para ver o arquivo e parar de acompanhar.

- **Menos cliques nas Carreiras de jogos:** quando uma música só tem correspondência provável (por exemplo, "Stevie Ray Vaughan and Double Trouble" no lugar de "Stevie Ray Vaughan"), a melhor opção já vem escolhida, com o selo **Provável: escolhida**, e o preview lista essas escolhas para você conferir. Para não usar, escolha "— nenhuma —". O app nunca escolhe sozinho uma chart que já é a exata de outra música da carreira, nem repete a mesma chart.

- **Carreiras de jogos liberam por estrelas:** nas carreiras que no jogo original liberam por músicas concluídas (Guitar Hero 1, II, III, Aerosmith, Rocks the 80s, World Tour, Live, Rock Band 1–4), o próximo capítulo agora pede **3 estrelas por música exigida**, como nas carreiras do Beatles Rock Band. "Concluir 4 de 5" vira 12 estrelas, então uma música ruim pode ser compensada por outra boa. É o padrão; quem preferir pode escolher "Como no jogo (por músicas)" na tela.

### Mudanças
- **Busca de charts:** saiu a opção "Preferir versões dos jogos originais". Quando o Encore diz que uma chart veio de um jogo, o app continua mostrando isso, só como aviso, mas essa versão não sobe mais na lista nem ganha destaque.

### Correções
- A exportação bloqueava as músicas baixadas pelo app ("Nenhum chart da biblioteca tem Artist/Title/Charter exatamente iguais") mesmo quando a Revisão já mostrava a campanha como pronta. Agora as duas usam a mesma análise: essas músicas geram só um aviso para atualizar as músicas no YARG antes de jogar.

### Importante
- DLC que falta nunca impede a criação e não muda a porcentagem do jogo.
- As listas vêm das tabelas da Wikipedia (revisões citadas em cada jogo) e não foram conferidas nos jogos. A DLC do Rock Band 1 a 4 ainda não entrou.

## [0.5.0-alpha.1] - 2026-12-12

### Novidades
- **Buscar as charts que faltam:** nas Carreiras de jogos e na Revisão de qualquer campanha, as músicas ausentes ganham o botão **Buscar**. O app procura no Chorus Encore (pela API oficial), mostra os resultados com a confiança, os instrumentos e a origem, e instala a que você escolher na sua pasta de músicas. Nada é baixado sem o seu clique.
- **Completar campanha:** busca todas as músicas que faltam de uma vez. Só as sugestões de confiança alta vêm marcadas; as outras esperam a sua escolha.
- **Fila de downloads:** progresso, cancelar, tentar de novo e desfazer. O desfazer só apaga o arquivo se ele ainda for exatamente o que o app instalou.
- **Uma pasta para cada jogo ou campanha** dentro da pasta de destino (por exemplo, `Rock Band 3`). Uma chart que você já tem em outra pasta não é baixada de novo. Dá para desligar.
- Charts recém-instaladas aparecem como **"instalada, aguardando o YARG"** até você atualizar as músicas no YARG e exportar o songs.json de novo.
- **Compartilhar campanhas com as charts certas:** ao exportar, o app pode gravar um arquivo `.chart-sources.json` ao lado do `.preset`, com as charts que você usou. Quem recebe os dois arquivos encontra a mesma chart com um clique.
- Botão **Buscar no RhythmVerse**, que abre o site com "Artista - Título" copiado.
- Com a busca desligada, o atalho **"Baixar as N que faltam…"** leva direto à configuração.

### Importante
- O recurso vem **desligado**. Ative em Configurações › Fontes de charts, onde também escolhe a pasta.
- O Career Studio não hospeda nem distribui charts: ele baixa do servidor oficial do Chorus Encore só o que você escolher. As charts são enviadas pela comunidade; baixar e usar é escolha sua.
- Ainda não foi testado jogando no YARG o caminho completo: instalar, atualizar as músicas no YARG, criar a campanha e jogar.

## [0.4.0-alpha.1] - 2026-12-12

### Novidades
- **Carreiras de jogos (Game Careers):** recrie a carreira de jogos de ritmo com as músicas que você já tem. São 21 jogos: Guitar Hero, Guitar Hero II, Encore: Rocks the 80s, Guitar Hero III, Aerosmith, World Tour, Metallica, Smash Hits, Guitar Hero 5, Band Hero, Van Halen, Warriors of Rock e Guitar Hero Live; Rock Band, Rock Band 2, Lego Rock Band, The Beatles: Rock Band, Green Day: Rock Band, Rock Band 3 e Rock Band 4; e Stage Tour. São recriações não oficiais, montadas a partir de fontes públicas que ficam listadas em cada jogo, junto com o que não deu para confirmar.
- Conferência da biblioteca por jogo: porcentagem encontrada, situação de cada tier e música, versões quando há mais de uma chart, correspondências prováveis para você confirmar e compatibilidade com o instrumento escolhido.
- Modo **Fiel** (só cria com todas as músicas obrigatórias) e modo **Adaptado** (deixa de fora as ausentes, aceita substitutas, ajusta os requisitos e remove capítulos vazios, sem nunca gerar campanha impossível).
- Lista das músicas que faltam em .txt ou .csv. Nada é baixado.
- Capas do **SteamGridDB**: ao abrir Carreiras de jogos, os jogos sem capa recebem uma automaticamente (o resultado com o mesmo nome do jogo e a capa mais bem avaliada). Quando o nome não bate, o app avisa para você conferir. Também dá para buscar e escolher outra capa na página do jogo. As capas são feitas pela comunidade e baixadas para o seu computador, com o crédito do autor. Precisa de uma chave gratuita sua do SteamGridDB, guardada criptografada pelo Windows (Configurações › Capas de jogos). Só o nome do jogo pesquisado é enviado.
- Também dá para importar uma capa do computador (PNG ou JPEG). Sem capa, o app mostra uma capa gerada.
- A campanha criada vai para a estante como qualquer outra: editar, exportar e jogar. O template original nunca muda.
- Para adicionar um jogo, basta um arquivo JSON na pasta de templates (veja docs/GAME-CAREERS.md).

## [0.3.0-alpha.1] - 2026-12-12

### Novidades
- Instalador para Windows e versão portátil. O app instalado usa a mesma pasta de dados de antes: campanhas, biblioteca, contextos e chaves aparecem como estão.
- Atualização pelo próprio app: verificação ao abrir (pode ser desligada) e em Configurações › Sobre e atualizações, com as notas da versão, download, conferência de autenticidade e instalação agora ou ao fechar. Dá para adiar ou pular uma versão.
- Backup automático dos dados na primeira abertura de cada versão nova (os 5 mais recentes ficam guardados).
- Interface em português e inglês (Configurações › Idioma / Language), incluindo os prompts de IA.
- Propostas de arte com IA no estilo de capa de jogo.

### Correções
- Campo de busca de artista do "Criar com IA" estava sem estilo.

## [0.2.0-alpha] - 2026-12-12

- Modo IA assistida opcional: contextos de banda, plano de campanha, por chatbot (copiar e colar, sem API) ou com a sua chave.

## [0.1.0-alpha] - 2026-12-11

- Primeira versão funcional do modo manual: biblioteca, identificação de Source, editor de campanha, exportação `.preset` e estante.
