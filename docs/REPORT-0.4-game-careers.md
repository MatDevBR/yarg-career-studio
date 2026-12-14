# Relatório 0.4.0-alpha.1: Game Careers (carreiras de jogos)

Commit de segurança antes desta etapa: `81498f8` (branch `feature/updates`, 0.3.0-alpha.1). O
trabalho desta etapa está no branch `feature/game-careers` e ainda não foi commitado.

## O que foi feito

Uma seção nova, **Carreiras de jogos / Game Careers**, recria carreiras de jogos de ritmo a partir de
templates JSON locais:

template → conferência da biblioteca → escolhas do usuário → plano → campanha criada pelas operações
do editor que já existiam → estante.

A campanha criada é um projeto comum: edita, exporta e joga pelo fluxo de sempre. O template nunca é
alterado.

| Camada | Arquivos | Papel |
|---|---|---|
| Formato | `packages/core/src/catalog/template.ts` | `parseGameTemplate`: validação estrita, que nunca lança. Valida o `VenueSize` contra o perfil b4472. O primeiro tier principal tem que ser `start`. Exige `unofficial: true`, fontes `https` com data e `art` sem imagens. Preserva campos desconhecidos da raiz. |
| Conferência | `packages/core/src/catalog/match.ts` | `LibraryMatcher`: classifica cada chart como exata (pré-selecionada), provável (nunca pré-selecionada) ou ausente. Ordena as versões, confere a compatibilidade por instrumento (`chartsAvailable`) e marca charts duplicadas (mesmo Artist/Title/Charter) como ambíguas. |
| Criação | `packages/core/src/catalog/build.ts` | `planGameCareer` cobre os modos Fiel e Adaptado, substitutas, ignoradas, duplicadas e o recálculo dos requisitos sobre o que sobrou. `buildCampaignFromGameCareer` usa `newCampaign`/`addTier`/`addSong` e termina com `analyzeProgression`. Também: lista de ausentes em txt/csv. |
| Serviço | `packages/services/src/catalog/` | Carrega os templates embutidos e os do usuário (os inválidos aparecem listados). Faz detalhe, conferência, preview, criação e lista de ausentes. Capas locais ficam atrás de `CoverArtProvider`. |
| Desktop | `apps/desktop/src/main/index.ts`, `shared/ipc.ts`, `preload/index.ts` | 9 métodos `catalog.*` na lista fechada de IPC. Diálogos de capa e de lista de ausentes. As capas são servidas por `ycs-media://catalog/<id>`. |
| Capas do SteamGridDB | `packages/services/src/catalog/{steamGridDb.ts, coverSearch.ts, steamGridDbFake.ts}`, `components/CoverSearch.tsx`, `screens/AiSettings.tsx` | Busca opcional de capas, com a chave do próprio usuário (`safeStorage`) e 7 métodos `covers.*` no IPC. Busca automática ao abrir o catálogo, só para jogos sem capa: usa o resultado de nome igual, senão o primeiro com aviso "confira", e pode ser desligada. Na tela do jogo, o usuário também escolhe jogo e capa manualmente. A imagem é baixada para `catalog/art/`, com o crédito do autor. Seção nova em Configurações. |
| Interface | `screens/GameCatalog.tsx`, `screens/GameDetail.tsx`, `App.tsx`, `Shelf.tsx`, `Editor.tsx`, `editor/Overview.tsx`, `styles.css`, `Icon.tsx` | Grade de capas com filtros, busca, % da biblioteca e capa gerada quando não há uma. Página do jogo em 4 passos. Selo "Recriação" na estante e origem do projeto no editor. Tudo em PT e EN. |
| Templates | `catalog/games/**`, `catalog/schema/game-career.schema.json` | 21 jogos (13 Guitar Hero, 7 Rock Band e Stage Tour) e o schema para colaboradores. |
| Pacote | `apps/desktop/electron-builder.yml` | `extraResources` leva `catalog/games/**/*.json` para `resources/catalog/games`. |
| Ferramentas | `scripts/catalog-check.ts` (`npm run catalog:check`) | Valida os templates e monta cada carreira com uma biblioteca fictícia completa. |

## Decisões

- **Desbloqueio conforme o jogo.** Carreiras por músicas (GH3, Rock Band) viram `CompletionCount`; por
  estrelas (GH Metallica, Beatles, Stage Tour) viram `StarCount`. Você sugeriu estrelas para Rock Band,
  mas a fonte usada diz que, no Rock Band 1, o próximo tier exige **concluir todas as músicas** do
  anterior. Por isso o template de Rock Band usa `songs`. Se preferir estrelas, a troca está no próprio
  template.
- **Encore = última música do tier**, marcada "Encore" na descrição (decisão sua). Batalhas viram
  músicas normais, marcadas como adaptadas.
- **Requisitos recalculados depois das ausências.** "Concluir 4" com 3 presentes vira 3. As estrelas
  são escaladas e limitadas ao máximo possível. Se o primeiro tier ficar vazio, o seguinte começa
  liberado. Toda adaptação aparece no preview e na descrição da campanha.
- **Prováveis nunca são escolhidas sozinhas.** Ao vivo, remaster, feat., covers (`originalArtist`) e
  artista contido no outro precisam de confirmação no seletor.
- **Charts duplicadas.** Duas charts com Artist/Title/Charter idênticos aparecem como "Ambígua
  (duplicada)", e o preview avisa que a campanha terá uma pendência na Revisão. Foi encontrado na
  verificação ponta a ponta ("Before I Forget" duplicada na biblioteca de teste).
- **% nos cards.** O catálogo confere localmente a primeira carreira de cada jogo, com o
  instrumento original. Leva cerca de 5 a 10 ms por jogo com 641 charts.
- **Template do usuário com id repetido:** vale o embutido, e o do usuário aparece como problema.
- **Sem rede e sem dependências novas.**

## Pesquisa e fidelidade

As fontes ficam registradas em cada template, junto com a data de acesso.

| Jogo | Estrutura | O que não foi confirmado (fica em `unverified`) |
|---|---|---|
| Guitar Hero III | Original: 8 tiers com encores e as 3 batalhas, bônus da loja e TTFAF liberada ao terminar | Encore do tier 8; nomes dos locais; ordem das bônus; carreira co-op não incluída |
| Guitar Hero: Metallica | Original: tiers e locais; variantes PS3/360 e PS2/Wii | Ordem dentro dos tiers (a fonte é alfabética); totais de estrelas (usada média de 3 por música); carreiras por instrumento |
| Rock Band | **Adaptada**: 9 tiers cronológicos de 5 músicas + bônus | Os tiers reais por instrumento não estão em fonte aberta |
| The Beatles: Rock Band | **Reconstruída**: um capítulo por local e fase, como a fonte registra para cada música; "The End" como encore final | Divisão e ordem exatas; regra de desbloqueio (usada média de 3 estrelas) |
| Stage Tour | **Adaptada**: 10 shows na ordem da lista oficial | Setlist parcial (69 de 90+ confirmadas em 04/11/2026); o jogo não tem carreira tradicional (Tour Mode roguelite) |
| Guitar Hero (2005) | Original: 6 tiers de 5 + 17 bônus | Locais; ordem das bônus; regra de 3 ou 4 músicas nas dificuldades baixas (usado todas) |
| Guitar Hero II | Original: carreiras de PS2 (40) e Xbox 360 (48), 8 tiers com encores, bônus (24 e 26) | Qual dos 8 locais citados é cada tier; ordem das bônus |
| Encore: Rocks the 80s | Original: 6 tiers de 5 com encore; o jogo não tem bônus | Locais; número de músicas exigido por dificuldade |
| Guitar Hero: Aerosmith | Original: 6 capítulos com local, bandas de abertura, encores e a batalha contra Joe Perry; 11 músicas da The Vault | A fonte diz 10 músicas na The Vault, mas a tabela tem 11 (mantidas as 11) |
| Guitar Hero World Tour | Original: 18 shows na carreira de guitarra (com os 2 duelos) e 18 na de banda | Quais shows cada show libera (usada a sequência da fonte); carreiras de baixo, bateria e vocal |
| Guitar Hero Smash Hits | Original: 8 locais nas carreiras de guitarra e de banda | Totais de estrelas (usada média de 3 por música) |
| Guitar Hero 5 | Original: 14 locais por estrelas, mesma ordem para qualquer instrumento | Totais de estrelas; shows patrocinados não incluídos |
| Band Hero | Original: 11 locais, na coluna Order da fonte | Totais de estrelas; setlist de DS não incluído |
| Guitar Hero: Van Halen | Original: 10 locais nas carreiras de guitarra e de banda | Regra de desbloqueio (usada média de 3 estrelas); a fonte não marca encores |
| Warriors of Rock | Original: Quest Mode, um capítulo por personagem, 2112, The Beast e Demigod of Rock | Estrelas para recrutar cada personagem; poderes não reproduzidos |
| Guitar Hero Live | **Reconstruída**: um capítulo por set (local e banda fictícia), 13 sets | Ordem dos sets e das músicas; guitarra de 6 botões não conferida; GHTV fora |
| Rock Band 2, 3 e 4 | **Adaptada**: tiers cronológicos de ~7 músicas (84, 83 e 65 músicas do disco) | A fonte não documenta tiers; músicas gratuitas por código (RB2), pré-venda e Rivals (RB4) fora |
| Lego Rock Band | Original: 7 tiers do modo história | Ordem dentro do tier (a fonte é alfabética); estrelas e fãs (usada média de 3 estrelas) |
| Green Day: Rock Band | **Reconstruída**: 10 sets em 3 locais, todos liberados como no jogo | Ordem dos locais (escolhida pelo Career Studio) |

**Jogos novos (segunda leva):** os 16 templates acima foram gerados por script a partir do wikitext das
páginas da Wikipedia citadas em cada um (acesso em 12/12/2026), sem digitação manual. A ordem dentro
de cada tier vem das chaves de ordenação escondidas nas tabelas da fonte (ex.: "5.4" = tier 5,
posição 4) e não foi conferida nos jogos. Ficaram de fora os jogos portáteis e de celular (Guitar
Hero On Tour, Rock Band Unplugged, Guitar Hero Carnival e afins), Rock Band Blitz (outra jogabilidade),
os Rock Band Track Packs e o AC/DC Live, que não têm carreira documentada.

Os wikis de fãs (Fandom) recusaram o acesso automático (HTTP 402). Os espelhos desses wikis foram
bloqueados pela proteção do ambiente, e isso não foi contornado. Guias de terceiros sobre o Stage Tour
deram HTTP 403. Por isso os templates usam só Wikipedia e sites oficiais, e as lacunas estão
documentadas. A contagem de The Beatles: Rock Band foi conferida de novo: a fonte diz 45 músicas, mas
a tabela tem 44 linhas, porque o medley Sgt. Pepper / With a Little Help from My Friends conta como
duas. O template tem as 44 faixas.

## Testes

- `npx vitest run`: **22 arquivos, 353 testes passando** (eram 204; 280 antes dos 16 jogos novos). Novos:
  - `packages/core/src/catalog/catalog.test.ts`:
    - cada arquivo de `catalog/games/` é válido, cita fontes e não traz mídia;
    - as contagens de cada jogo novo (principais, bônus e tiers por carreira) batem com as tabelas da
      fonte, e encores, batalhas e locais de World Tour, Aerosmith e Green Day vêm da fonte;
    - cada carreira com todas as músicas cria campanha válida e alcançável;
    - **60 rodadas de remoção aleatória por carreira** sempre geram campanha alcançável, sem erro de
      validação e com a ordem original;
    - o schema segue os enums do código;
    - validação do formato;
    - identificação: maiúsculas, apóstrofos, "The", "(Live)", feat., aliases, covers e duplicadas;
    - instrumento;
    - Fiel e Adaptado: GH3 com os critérios `[0, 5, 11, 16, 21, 27, 32, 37, 0, 42]`, "4 → 3",
      substituição, ignoradas, duplicadas, incompatível, sem identidade e estrelas escaladas;
    - texto no singular;
    - lista txt/csv.
  - `packages/services/src/catalog/catalog.test.ts`, com 9 testes, num Studio em pasta temporária:
    - catálogo com template do usuário e template quebrado;
    - totais da conferência;
    - bloqueios do modo Fiel;
    - confirmar uma provável;
    - criar, editar e exportar `.preset` (relido com `readPresetFile`);
    - o template fica intacto;
    - modo Adaptado, substituta, capas e entradas inválidas.
  - `packages/services/src/catalog/coverSearch.test.ts`, com 19 testes, usando um SteamGridDB simulado e
    sem rede:
    - cabeçalho Bearer, termo codificado na URL e a query exata dos grids;
    - leitura que tolera campos faltando;
    - filtros de retrato, `https`, `nsfw`, `humor` e `mime`, a ordenação e o limite de 24;
    - erros 401, 429, 500, rede, timeout e JSON inválido, sem a chave nas mensagens;
    - download: só `https`, só PNG ou JPEG (WebP só nas miniaturas), limite de tamanho e a chave
      nunca enviada ao CDN;
    - chave: formato, dica com os 4 últimos caracteres e recusa sem armazenamento seguro;
    - aplicar só ids vindos da API;
    - crédito gravado, e apagado ao importar um arquivo ou remover a capa;
    - crédito malformado ignorado;
    - busca automática:
      - escolha do jogo, por nome igual ou pelo primeiro resultado;
      - só jogos sem capa;
      - removidas não voltam e jogos sem resultado não são buscados de novo;
      - desligar e religar;
      - chave recusada interrompe;
      - a preferência fica salva.
- `YCS_NO_FIXTURES=1 npx vitest run`: 13 arquivos, 224 testes. Os testes do catálogo não dependem das
  fixtures privadas e rodam no GitHub Actions.
- `npm run typecheck`: sem erros. `npm run catalog:check`: 21/21 válidos.
- **Ponta a ponta na janela real**, em modo de captura com dados isolados (`YCS_DATA_DIR`, cópia da
  biblioteca de teste) e em PT e EN:
  1. catálogo;
  2. detalhe do GH3 com o relatório: 9,5% das obrigatórias e 1 provável;
  3. modo Adaptado, com o preview de 5 capítulos e 6 músicas;
  4. "Criar campanha" e "Criar e personalizar";
  5. a campanha na estante com o selo "Recriação";
  6. editor e Revisão.
- **App empacotado** (`npm run app:dist:dir`): `resources/catalog/games` continha os 5 templates da
  primeira leva, e o executável abriu o catálogo e o detalhe a partir deles. Com os 21 jogos, o app foi
  conferido só em modo de desenvolvimento (catálogo, World Tour, Aerosmith e GH Live, com capas
  simuladas). O `extraResources` usa um glob, então os arquivos novos entram no pacote sem mudança.

## Limitações reais

- **Teste humano no YARG pendente:** importar uma campanha criada e conferir o desbloqueio por
  `CompletionCount` (GH3, Rock Band) e `StarCount` (Beatles, Metallica, Stage Tour). A semântica de
  `CompletionCount` não foi verificada no jogo.
- O YARG não tem encore, batalha, loja, fãs nem instrumento fixo. Cada template diz como adaptou.
- "Falta identificar" depende do scan das pastas de músicas, na Biblioteca. A tela do jogo não tem um
  diálogo de identificação manual próprio. A alternativa é criar em modo Adaptado e identificar no
  editor.
- A % dos cards considera a primeira carreira e o instrumento original do jogo.
- A capa importada vira o fundo da campanha criada. Trocar a capa depois não muda campanhas que já
  existem.
- **Busca automática:** quando nenhum resultado tem o mesmo nome do jogo, o primeiro pode ser outro
  jogo (outra edição ou plataforma). A capa fica marcada "confira se é o jogo certo".
- **SteamGridDB sem teste com a API real:** não há uma chave disponível no desenvolvimento. Cliente,
  serviço e telas foram testados com um SteamGridDB simulado, que segue o formato do cliente oficial.
  Falta um teste humano com a chave do usuário: buscar "Guitar Hero III", aplicar uma capa e conferir
  catálogo, detalhe e o fundo de uma campanha criada.
- **Da API do SteamGridDB não foram confirmados:** limites de requisição, termos de uso para apps e o
  domínio das imagens. A documentação oficial só carrega no navegador. Os campos `nsfw`, `humor` e
  `mime` aparecem em só uma das duas fontes lidas e são tratados como opcionais.

## Como reproduzir

```cmd
npm test
npm run typecheck
npm run catalog:check
npm run app            :: Carreiras de jogos → um jogo → Adaptado → Criar campanha
```

Para capturas isoladas, sem tocar nos seus dados, compile com `npm run app:build` e rode `npx electron .`
em `apps\desktop` com estas variáveis:

- `YCS_DATA_DIR=<pasta de teste>`
- `YCS_CAPTURE_DIR=<saída>`
- `YCS_CAPTURE_ROUTES=/games;;/games/gh3-legends-of-rock`

No Git Bash, use caminhos do Windows e `MSYS_NO_PATHCONV=1` quando houver só uma rota; senão o
`/games` é convertido em caminho.

## Adicionar um jogo

Veja [docs/GAME-CAREERS.md](GAME-CAREERS.md). É um arquivo novo em `catalog/games/<franquia>/`,
sem mudar código, seguido de `npm run catalog:check` e `npm test`.
