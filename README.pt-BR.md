# YARG Career Studio

**v0.5.0-alpha.1** · *[English version](README.md)*

O **YARG Career Studio** é um aplicativo para Windows que cria **modos carreira para o [YARG](https://github.com/YARC-Official/YARG)** com as músicas que você já tem.

Você monta a campanha: capítulos, músicas e quantas estrelas cada capítulo pede para liberar o próximo. O app gera o arquivo `.preset` que o próprio YARG importa. Depois é só jogar a sua carreira dentro do YARG, com progresso salvo como em qualquer carreira do jogo.

O app **não modifica o YARG** e não mexe nos seus perfis, saves ou configurações do jogo. Ele só **lê** as pastas do YARG e entrega um arquivo pronto para importar.

![Estante de campanhas](docs/images/estante.png)

## Duas formas de usar

<table>
<tr>
<td width="50%" valign="top">

### Crie a sua carreira

Monte uma campanha do zero com as músicas da sua biblioteca. Por exemplo, a história de uma banda em sete capítulos, ou uma turnê com as suas músicas favoritas.

- Arraste músicas para capítulos e defina quantas estrelas cada um pede.
- O app confere se a carreira é possível de completar.
- Escolha a arte de fundo do menu de carreira.
- **Opcional:** peça ajuda a uma IA. Pode ser pelo chatbot que você já usa, copiando e colando, sem custo extra.

![Editor: setlist](docs/images/setlist.png)

</td>
<td width="50%" valign="top">

### Reviva carreiras de jogos clássicos

Escolha entre **21 jogos de Guitar Hero e Rock Band** (e Stage Tour) e o app recria a carreira daquele jogo com as músicas que você tem.

- Veja na hora quanto da carreira a sua biblioteca cobre.
- Falta música? **Busque e instale as charts que faltam** sem sair do app.
- Crie a campanha completa (modo Fiel) ou só com o que você tem (modo Adaptado).
- São recriações feitas por fãs, com as fontes listadas em cada jogo.

![Carreiras de jogos](docs/images/carreiras.png)

</td>
</tr>
</table>

## Como funciona, em 5 passos

1. **No YARG**, exporte a lista das suas músicas: **Settings › File Management › Export Songs**. Isso gera o `songs.json`.
2. **No Career Studio**, importe esse arquivo em **Biblioteca**. O app também lê as suas pastas de músicas, sem alterar nada, para identificar cada chart do jeito que o YARG identifica.
3. **Crie uma carreira** no editor ou **recrie a de um jogo** em **Carreiras de jogos**.
4. Clique em **Exportar .preset**.
5. **No YARG**, importe o arquivo em **Settings › Presets › Career Presets › Import** e jogue.

> Testado no jogo (YARG Nightly b4472): uma campanha criada no app foi importada no YARG, o primeiro capítulo foi jogado e o capítulo seguinte foi liberado pelos requisitos definidos no app.

## Instalação

**Requisitos:** Windows 10 ou 11 (64 bits) e o YARG instalado.

Baixe da [página de releases](https://github.com/MatDevBR/yarg-career-studio-releases/releases):

- **`YARG-Career-Studio-Setup-<versão>.exe`** (instalador): instala só para o seu usuário, sem pedir administrador, e cria atalhos. Desinstala pelo Windows.
- **`YARG-Career-Studio-<versão>-portable.exe`** (portátil): um único arquivo, sem instalação. Não se atualiza sozinho.

O instalador publicado pode ser de uma versão anterior a esta. Para ter tudo o que está descrito aqui, rode a partir do código (veja [Para desenvolvedores](#para-desenvolvedores)).

Os executáveis **não são assinados**. Na primeira vez, o Windows SmartScreen pode avisar "O Windows protegeu o computador". Clique em **Mais informações › Executar assim mesmo**.

**Seus dados** ficam em `%APPDATA%\YARG Career Studio`: campanhas, capas, biblioteca e configurações. Atualizar ou desinstalar o app **não apaga** essa pasta.

**Atualizações:**
- O app instalado verifica se há versão nova ao abrir. Dá para desligar isso.
- Mostra as notas da versão e pergunta antes de instalar.
- Confere a autenticidade do download antes de instalar.
- Faz um backup dos seus dados na primeira abertura de cada versão nova.

**Idioma:** português do Brasil ou inglês, em **Configurações › Idioma / Language**.

## O que cada parte faz

### Estante
É a tela inicial. Suas campanhas aparecem como capas de jogo, com capítulos, músicas, estrelas e se estão prontas para exportar. Daqui você cria, importa (`.preset`), duplica, exporta e remove campanhas.

### Biblioteca
É de onde vêm as músicas que o app conhece.

![Biblioteca](docs/images/biblioteca.png)

- Importa o `songs.json` que o YARG exporta e **acompanha o arquivo**: quando você faz o Export Songs de novo salvando por cima dele, o app recarrega a biblioteca sozinho.
- Lê as suas pastas de músicas, **somente leitura**, para descobrir a "Source" de cada chart: a informação que o YARG usa para reconhecer a música. As regras de leitura são as mesmas do YARG.
- Campanhas que você já viu funcionando no jogo podem servir de referência confirmada.

### Carreiras de jogos
Recria a carreira de 21 jogos com as músicas que você tem.

| Página do jogo | Buscar uma chart que falta |
|---|---|
| ![Página do jogo: músicas encontradas e ausentes](docs/images/carreira-jogo.png) | ![Buscar chart](docs/images/buscar-chart.png) |

- **Jogos:** Guitar Hero (GH1 a Warriors of Rock e GH Live), Rock Band (Rock Band a Rock Band 4, Lego, The Beatles e Green Day) e Stage Tour.
- **Conferência:** para cada jogo, o app mostra a porcentagem encontrada, a situação de cada música e se a chart tem o instrumento que você quer tocar. Correspondências duvidosas (ao vivo, remaster, cover…) **nunca** são escolhidas sozinhas.
- **Modo Fiel:** só cria a campanha com todas as músicas obrigatórias.
- **Modo Adaptado:** deixa de fora o que falta, aceita substitutas e ajusta os requisitos. A carreira sempre termina possível de completar.
- **DLCs:** 11 jogos (GH2, GH3, World Tour, GH5, Warriors of Rock, Band Hero, Rock Band 1 a 4 e The Beatles: Rock Band) mostram também as músicas baixáveis, pacote por pacote. Se quiser, elas entram como capítulos à parte, um por ano, liberados desde o início ou depois da carreira. DLC que falta nunca impede a criação.
- **Capas:** opcionais, do SteamGridDB, com a sua chave gratuita. Também dá para usar uma imagem sua. Sem capa, o app mostra uma capa gerada.
- **O que vem com o app:** os templates são arquivos locais **sem músicas, charts nem imagens**. Cada jogo lista as fontes públicas usadas e o que não deu para confirmar. Para adicionar um jogo, basta um arquivo novo: veja [docs/GAME-CAREERS.md](docs/GAME-CAREERS.md).

### Buscar as charts que faltam
Quando falta música, o app pode procurar a chart no [Chorus Encore](https://www.enchor.us), como um cliente opcional da API pública dele para charts da comunidade, e instala a que você escolher.

![Completar campanha](docs/images/completar-campanha.png)

- **Buscar:** procura uma música. Os resultados mostram a confiança, os instrumentos, o charter e a origem.
- **Completar campanha:** procura todas as que faltam de uma vez. Só as sugestões de confiança alta vêm marcadas, e nada é baixado sem você clicar em **Instalar**.
- **Uma pasta para cada jogo ou campanha:** as charts vão para uma subpasta, como `Songs\Green Day Rock Band\`. Uma chart que você já tem não é baixada de novo.
- **Fila de downloads:** com progresso, cancelar, tentar de novo e **desfazer**.
- **Depois de instalar:** a campanha já pode ser exportada, com um aviso. Antes de jogar, abra o YARG e atualize as músicas. Até o `songs.json` novo chegar (salvo por cima do acompanhado), a música aparece como "instalada, aguardando o YARG".
- **RhythmVerse:** o botão "Buscar no RhythmVerse" abre o site no navegador. O app não baixa nada de lá, porque o site não oferece acesso para aplicativos.
- **Vem desligado:** ative em **Configurações › Fontes de charts**. Detalhes, limites e regras em [docs/CHART-SOURCES.md](docs/CHART-SOURCES.md).

### Editor de campanha
É onde você monta e ajusta qualquer campanha, criada por você ou recriada de um jogo.

![Visão geral](docs/images/visao-geral.png)

- **Visão geral:** nome, descrição e arte do menu de carreira, com uma prévia de como fica no YARG.
- **Setlist:** a biblioteca de um lado e os capítulos do outro. Arraste, reordene e mova músicas entre capítulos.
- **Progressão:** a jornada de estrelas, com o requisito de cada capítulo e uma sugestão automática de dificuldade.
- **Revisão:** diz se está tudo pronto para exportar, aponta músicas não resolvidas e mostra o que mudou desde o original.
- Tem desfazer e refazer (Ctrl+Z / Ctrl+Y) e salva sozinho.

| Progressão | Revisão |
|---|---|
| ![Progressão](docs/images/progressao.png) | ![Revisão](docs/images/revisao.png) |

### Exportar e compartilhar
- **Exportar:** gera o `.preset` no formato exato que o YARG grava. IDs e campos que o app não conhece são preservados, então editar uma campanha não apaga o seu progresso.
- **Bloqueios e avisos:** o app bloqueia a exportação se alguma música não foi resolvida (dá para exportar um rascunho de propósito). Também avisa se uma campanha com o mesmo Id já está instalada no YARG.
- **Compartilhar com as charts certas:** junto com o `.preset`, o app pode gravar um arquivo `.chart-sources.json` com as charts que você instalou pelo app. Quem receber os dois arquivos encontra **a mesma chart** com um clique. O arquivo não leva músicas, caminhos nem dados pessoais.

### IA opcional
Ajuda a montar uma campanha a partir das músicas de um artista. Funciona de dois jeitos:

- **Chatbot (copiar e colar, sem custo extra):** o app monta o pedido, você cola no ChatGPT, Gemini, Claude ou outro, e cola a resposta de volta.
- **Pela API**, com a **sua própria chave**, guardada criptografada pelo Windows.

| Resposta do chatbot | Revisão antes de criar |
|---|---|
| ![Criar com IA pelo chatbot](docs/images/ia-chatbot.png) | ![Revisão da campanha gerada](docs/images/ia-revisao.png) |

- A IA só escolhe entre músicas que **existem na sua biblioteca**. IDs, identidades das músicas e requisitos são calculados pelo app.
- Tudo é revisado e editável antes de criar.
- **Contextos de banda:** um resumo por artista (eras, discos, estética) que a IA usa e você pode editar.
- **Arte com IA:** propostas de arte de fundo no estilo de capa de jogo, sem logotipos nem pessoas reais.

![Contextos de banda](docs/images/contextos.png)

Sem IA, o app funciona igual, inteiro e offline.

## Privacidade, segurança e direitos

- **Nunca grava nas pastas do YARG:** perfis, saves, controles e carreiras instaladas são só lidos. O app recusa gravar dentro delas.
- **Seu progresso fica:** o save do YARG é ligado ao Id da campanha. Editar preserva os IDs, e duplicar cria IDs novos de propósito.
- **Chaves de API:** ficam criptografadas, nunca aparecem na tela inteiras e nunca vão para exportações ou logs.
- **Internet só quando você usa:** IA, capas, busca de charts e atualizações. O resto funciona offline.
- **O app não distribui músicas, charts nem artes.** Na busca de charts, ele baixa do servidor oficial do Chorus Encore só o que você escolher. As charts são enviadas pela comunidade, e baixar e usar é escolha sua. Quando o Encore diz que uma chart veio de um jogo, o app só mostra isso como aviso, nunca a coloca à frente das outras, e avisa que não é possível confirmar se a cópia foi autorizada. Detalhes em [Direitos](docs/CHART-SOURCES.md#direitos).

## Limitações conhecidas

- **Carreiras de jogos:**
  - o desbloqueio por músicas concluídas ("Como no jogo") ainda não foi testado no jogo;
  - Rock Band 1 a 4 e Stage Tour têm estrutura adaptada;
  - The Beatles: Rock Band, Green Day: Rock Band e GH Live são reconstruídos;
  - o setlist de Stage Tour é parcial;
  - as listas de DLC vêm das tabelas da Wikipedia e não foram conferidas nos jogos; a DLC do Rock Band 1 a 4 é dividida por era (cada jogo lista a DLC lançada enquanto era o mais recente).

  Veja [docs/REPORT-0.4-game-careers.md](docs/REPORT-0.4-game-careers.md).
- **Botão Jogar:** ainda não existe. O YARG não tem um comando para abrir uma carreira diretamente, então por enquanto você exporta e importa no YARG.
- **Executáveis:** não são assinados, então o SmartScreen avisa na primeira instalação. A versão portátil não se atualiza sozinha.
- **Leitura das pastas de músicas:** pacotes `songs_updates`/`songs_upgrades` e músicas UltraStar não são lidos.

## Próximos passos

O app está perto da sua forma final. Falta:

1. **Launcher:** botão Jogar e detecção da instalação do YARG.
2. **Pacote para compartilhar** campanha, arte e dicas de charts num arquivo só.
3. **Presets visuais** e integração com a Steam.

## Para desenvolvedores

**Rodar a partir do código:** precisa do [Node.js](https://nodejs.org) 22.2 ou mais novo. Dê dois cliques em **`Abrir Career Studio.cmd`** ou use o terminal:

```cmd
npm install
npm run app            :: modo desenvolvimento
npm run app:build      :: compila em apps/desktop/out
npm run app:dist       :: gera o instalador e o portátil em apps/desktop/release
```

O modo desenvolvimento usa outra pasta de dados, `%APPDATA%\YARG Career Studio (dev)`, e mostra o selo **DEV**. `npm run dev:seed` **copia** os dados do app instalado para lá. `YCS_DATA_DIR` aponta para uma pasta de teste isolada.

**Testes:**

```cmd
npm test               :: 489 testes (Vitest; IA, capas e busca de charts com serviços simulados, sem rede)
npm run typecheck      :: núcleo, serviços e desktop
npm run catalog:check  :: valida os templates das Carreiras de jogos
```

Parte dos testes usa arquivos privados em `fixtures/`, que não vão para o repositório. Sem eles, 24 arquivos com 360 testes rodam.

**Estrutura:**

```
packages/core      @ycs/core      regras puras: preset, ZIP, validação, biblioteca, carreiras de jogos, ranking de charts
packages/host      @ycs/host      acesso a disco: leitura segura, escrita atômica, leitura das pastas de músicas
packages/services  @ycs/services  estado do app: projetos, catálogo, IA, capas, busca e instalação de charts
packages/cli       ycs            ferramenta de linha de comando (inspect, validate, resolve, diff, export)
catalog/           templates das Carreiras de jogos (JSON) e o schema
apps/desktop       Electron + React (main, preload, renderer)
docs/              contratos verificados do YARG, arquitetura e relatórios
```

**Documentação:**
- [docs/DISCOVERY.md](docs/DISCOVERY.md): o que foi verificado no código do YARG (formato, IDs, Source, instalação, saves).
- [docs/GAME-CAREERS.md](docs/GAME-CAREERS.md): carreiras de jogos e como adicionar um jogo.
- [docs/CHART-SOURCES.md](docs/CHART-SOURCES.md): busca e instalação de charts.
- [docs/AI-PROVIDERS.md](docs/AI-PROVIDERS.md): regras do modo IA.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/ESPECIFICACAO.md](docs/ESPECIFICACAO.md) e [docs/RELEASES.md](docs/RELEASES.md).
- Relatórios: [Fase 1](docs/REPORT-FASE1.md), [Interface](docs/REPORT-UI.md), [IA](docs/REPORT-IA.md), [0.3](docs/REPORT-0.3.md), [0.3 atualizações](docs/REPORT-0.3-updates.md), [0.4 Carreiras de jogos](docs/REPORT-0.4-game-careers.md), [0.5 Busca de charts](docs/REPORT-0.5-chart-sources.md), [DLCs](docs/REPORT-0.5-dlc.md), [songs.json acompanhado](docs/REPORT-0.5-library-sync.md) e [desbloqueio por estrelas](docs/REPORT-0.5-star-unlock.md).
- [CHANGELOG.md](CHANGELOG.md): o que mudou em cada versão.

## Sobre as capturas

As telas usam a biblioteca de teste do autor e dados de demonstração:
- os fundos das campanhas foram gerados por código (luzes de palco);
- a campanha do Linkin Park veio de uma resposta de exemplo, não de um chatbot real;
- as capas das Carreiras de jogos são as geradas pelo app, sem arte de terceiros;
- a busca de charts usou um **Encore simulado**: os charters dos resultados ("Outro Charter", "Charter Exemplo"…) são fictícios.

## Apoie

O YARG Career Studio é gratuito e open source, e vai continuar assim: sem versão paga, recursos bloqueados ou anúncios. Se quiser apoiar o desenvolvimento, você pode contribuir voluntariamente pelo [GitHub Sponsors](https://github.com/sponsors/MatDevBR). As contribuições apoiam o software, não músicas ou charts.

## Licença

[MIT](LICENSE), exceto alguns arquivos que reproduzem lógica do YARG/YARG.Core e ficam sob LGPL-3.0 (veja [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)). A licença cobre só o código deste projeto. O YARG, as músicas, as charts e as artes pertencem aos seus autores.

## Aviso

Projeto independente e não oficial, sem afiliação com o YARG, a Harmonix, a Activision, a Neversoft, o Chorus Encore, o RhythmVerse ou as marcas citadas. As carreiras de jogos são recriações feitas por fãs. O app não distribui músicas, charts nem artes. O YARG é licenciado sob LGPL v3.
