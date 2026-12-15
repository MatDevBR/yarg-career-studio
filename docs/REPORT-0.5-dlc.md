# Relatório: DLCs como capítulos à parte nas Carreiras de jogos

Branch `feature/chart-sources`, a partir do `f4b9dc8` (0.5.0-alpha.1). Publicado na 0.5.0-alpha.2.

## O que foi feito

Os jogos que têm DLC documentada mostram as músicas baixáveis, pacote por pacote, com a conferência da
biblioteca. Se o usuário marcar **Incluir DLCs**, os pacotes escolhidos entram na campanha como
**capítulos à parte, um por ano de lançamento** ("DLC 2008", "DLC 2009"…). Eles ficam depois de todos
os tiers do jogo e são liberados **desde o início** ou **depois de terminar a carreira**, à escolha
do usuário.

| Camada | Arquivos | Papel |
|---|---|---|
| Formato | `packages/core/src/catalog/template.ts` | Bloco opcional `dlc` (`platforms`, `note`, `packs[]` com `id`, `name`, `released`, `songs`). Validação estrita: data `AAAA-MM-DD` ou `AAAA-MM`, ids únicos, ids diferentes dos do disco e pacote com músicas. Helpers `dlcChapters`, `dlcTemplateTiers`, `dlcPackOf` e `dlcSongs`. Sem mudar o `formatVersion`: versões antigas guardam o bloco em `extra` e o ignoram. |
| Plano | `packages/core/src/catalog/build.ts` | `PlanInput.dlc = { packIds, unlock }`. Os capítulos de DLC são tiers bônus. A DLC ausente vai para `dlcOmitted`: não bloqueia o modo Fiel nem entra em `omitted`. Também: `plan.dlc` (resumo), descrição "DLC: pacote" em cada música e `dlcAvailability`. |
| Serviço | `packages/services/src/catalog/{catalogApi,catalogService}.ts` | `GameSummaryDTO.dlcSongCount`, `GameDetailDTO.dlc` e `CatalogCheckDTO.dlc` (conferência por pacote, fora de `totals`). `GameCareerInput.dlc` é validado: só pacotes do template e regra conhecida. `templateSong` acha músicas de DLC, para a busca de charts. A lista de ausentes inclui a DLC escolhida. O IPC não mudou, porque o objeto `input` já passava inteiro. |
| Interface | `screens/GameDetail.tsx`, `screens/GameCatalog.tsx`, `styles.css` | Seção "DLC (capítulos à parte)": pacotes agrupados por ano em blocos recolhíveis, totais, nota de plataformas, "Incluir DLCs", regra de desbloqueio e atalhos de seleção ("Marcar todos", "Só os que têm músicas" e "Desmarcar todos"). Selo DLC no preview e nos cards. "Completar campanha" só inclui DLC quando ela está marcada. PT e EN. |
| Dados | 7 templates em `catalog/games/` (revisão 2) | Blocos `dlc`, mais uma adaptação, lacunas e a fonte com a revisão exata da Wikipedia (`oldid`). |
| Ferramentas | `scripts/catalog-check.ts`, `catalog/schema/game-career.schema.json` | O `catalog:check` monta cada jogo com toda a DLC, nas duas regras. O schema documenta o bloco `dlc`. |

## Decisões (suas)

- **Um capítulo por ano de lançamento.** O nome do pacote vai na descrição de cada música.
- **Rock Band 1 a 4 ficam para uma 2ª etapa:** a biblioteca compartilhada tem milhares de músicas.
- **Desbloqueio escolhido na criação:**
  - *liberadas desde o início*: `UnlockCriteria` 0;
  - *depois da carreira*, em carreira por músicas: `CompletionCount` = músicas principais que entraram;
  - *depois da carreira*, em carreira por estrelas: `StarCount` = 3 × músicas principais. É uma
    adaptação e aparece no preview. Não misturo `CompletionCount` numa carreira por estrelas, porque
    a semântica não foi verificada no YARG.

## Pesquisa e fidelidade

Fonte: as tabelas de DLC da Wikipedia, lidas pela API (`action=parse`, wikitext da seção) com uma
requisição por vez e pausa de 7 s, em 12/12/2026. Cada template cita a revisão usada (`oldid`).
Também:
- o extrator lê as colunas pelo cabeçalho, porque a ordem muda entre as páginas;
- a data vem da chave de ordenação e é comparada com o texto exibido;
- nenhuma música foi digitada à mão.

| Jogo | Músicas | Pacotes | Capítulos | Observações |
|---|---|---|---|---|
| Guitar Hero II | 24 | 8 | 2007 | Só no Xbox 360. Os Track Packs 1 a 4 são covers (coluna "Master recording?" = no) e viraram `version: "cover"`. |
| Guitar Hero III | 68 | 23 | 2007, 2008 | Inclui o Boss Battle Pack e o Death Magnetic, com 11 entradas porque "Suicide & Redemption" aparece em duas versões. "Inspired by" da fonte → `originalArtist`. |
| World Tour | 158 | 54 | 2008, 2009 | Country Rock Track Pack: a fonte diz dia 9 na ordenação e 8 no texto; ficou só o mês. |
| Guitar Hero 5 | 164 | 52 | 2009, 2010 | Datas divergentes no OneRepublic Track Pack e no Pop 1 Track Pack: ficou só o mês. |
| Warriors of Rock | 84 | 14 | 2010, 2011 | Inclui as 11 faixas do Telephantasm. |
| Band Hero | 9 | 3 | 2009, 2010 | A fonte diz que o Band Hero usa a biblioteca do GH5. Entram só as 9 músicas que ela lista como voltadas para o Band Hero. |
| The Beatles: Rock Band | 29 | 4 | 2009 | O pacote de "All You Need Is Love" se chama "Single", porque a fonte diz que ela saiu avulsa (a coluna da tabela é o álbum de origem). |

**Fora desta etapa:**
- **Sem DLC nas páginas usadas:** Guitar Hero (2005), Encore: Rocks the 80s, Aerosmith, Metallica,
  Smash Hits, Van Halen, GH Live, Green Day: Rock Band, Lego Rock Band e Stage Tour. Não foi inventada
  nenhuma lista.
- **Rock Band 1 a 4:** por decisão sua. Entrou na 2ª etapa (abaixo).

**Compatibilidade entre jogos** (a DLC do World Tour toca no GH5, a do GH5 no Warriors of Rock):
cada jogo lista só a própria DLC, e a compatibilidade fica na nota.

## Testes

- `npx vitest run`: **32 arquivos, 472 testes passando** (eram 463).
- `YCS_NO_FIXTURES=1 npx vitest run`: **23 arquivos, 343 passando** (eram 334).
- `npm run typecheck`: sem erros. `npm run catalog:check`: 21/21, cada jogo com DLC montado nas duas
  regras.
- Testes novos no core (`packages/core/src/catalog/catalog.test.ts`, bloco "DLC: capítulos à parte"):
  - contagens de cada bloco `dlc` iguais às tabelas da fonte, e jogos sem DLC sem o bloco;
  - DLC nunca obrigatória e nunca com id de música do disco;
  - capítulos por ano em ordem de data, com filtro de pacotes;
  - validação: data, id repetido, id do disco, pacote vazio e o bloco fora de `extra`;
  - carreira por músicas (GH3): "desde o início" sai com critério 0, "depois da carreira" com 42, e a
    batalha repetida fica de fora;
  - carreira por estrelas (GH5): `StarCount` 255 e a adaptação avisada;
  - DLC ausente não bloqueia o modo Fiel e não muda o % principal;
  - 60 rodadas de remoção aleatória (disco e DLC, no GH3 e no GH5, alternando as regras) sempre
    alcançáveis e sem erro de validação.
- Testes novos no serviço (`packages/services/src/catalog/catalog.test.ts`):
  - detalhe e conferência por pacote;
  - o total principal não muda;
  - `templateSong` acha a DLC;
  - preview com pacote desconhecido ignorado;
  - criar, exportar o `.preset` e reler: o último tier é "DLC 2007", `IsBonus`, `CompletionCount` 41;
  - lista de ausentes com a DLC, e sem ela quando não foi escolhida;
  - regra de desbloqueio inválida é recusada.
- **Desempenho:** a conferência com DLC leva no máximo 8,4 ms por jogo (GH5) com 641 charts.
- **Capturas de verificação** (modo de captura, dados de demonstração em `tmp/`, sem caminhos
  pessoais): grade com o selo DLC, seção DLC do World Tour, pacote aberto e preview com "DLC 2008"
  e "DLC 2009", em PT; Beatles com as regras de desbloqueio, em EN.

## Limitações reais

- **Teste humano (13/12/2026):** o usuário criou 3 campanhas e as 3 funcionaram no YARG. Não foi registrado quais recursos cada campanha usou. O `CompletionCount` ("Como no jogo") não foi conferido à parte.
- **Fonte:** as listas são a Wikipedia, sem conferência nos jogos. Plataformas e datas por música
  não foram verificadas.
- **Datas divergentes na fonte:** em 3 pacotes ficou só o mês.
- **Covers:** só o GH2 marca covers na tabela. Nas outras tabelas, todas as entradas são tratadas
  como gravações originais.
- **Rock Band 1 a 4:** ver a 2ª etapa abaixo.

## Arquivos modificados

- `packages/core/src/catalog/template.ts`, `build.ts`, `catalog.test.ts`
- `packages/services/src/catalog/catalogApi.ts`, `catalogService.ts`, `catalog.test.ts`
- `apps/desktop/src/renderer/src/screens/GameDetail.tsx`, `GameCatalog.tsx`, `styles.css`
- `catalog/games/guitar-hero/{guitar-hero-ii,gh3-legends-of-rock,gh-world-tour,guitar-hero-5,gh-warriors-of-rock,band-hero}.json`,
  `catalog/games/rock-band/the-beatles-rock-band.json`
- `catalog/schema/game-career.schema.json`, `catalog/README.md`, `scripts/catalog-check.ts`
- `docs/GAME-CAREERS.md`, `README.md`, `README.en.md`, `CHANGELOG.md` e este relatório

## Como reproduzir

```cmd
npm run catalog:check
npx vitest run packages/core/src/catalog packages/services/src/catalog
npm run app:dev
```

No app:
1. Abra **Carreiras de jogos** e escolha **Guitar Hero World Tour**.
2. Role até **DLC (capítulos à parte)**, abra o bloco **2008** e veja os pacotes.
3. Marque **Incluir DLCs** e escolha a regra de desbloqueio. No passo 4, o preview mostra
   "DLC 2008" e "DLC 2009".
4. Crie a campanha e exporte o `.preset`.

## 2ª etapa: Rock Band 1 a 4 (15/12/2026)

Branch `feature/rb-dlc`, a partir do `dd1903a` (0.5.0-alpha.4). Publicado na 0.5.0-alpha.5.

**Decisões suas:**
- **Por era.** A DLC do Rock Band é uma biblioteca só. Cada jogo lista a DLC lançada desde o seu
  lançamento norte-americano até a véspera do seguinte. A nota de cada jogo explica em quais outros
  jogos ela também toca.
- **Um capítulo por ano**, como no Guitar Hero.

**Fonte:** as páginas anuais "&lt;ano&gt; in downloadable songs for the Rock Band series" da Wikipedia:
- 2007 a 2013, 2015 a 2022 e 2023–24, com 16 páginas;
- não existe página de 2014;
- cada página tem uma tabela só;
- lidas pela API, uma por vez, com pausa de 7 s, em 15/12/2026;
- cada template cita o `oldid` de cada página usada.

As datas das eras vêm do infobox de cada jogo, também com `oldid`: Rock Band 20/11/2007, Rock Band 2
14/09/2008, Rock Band 3 26/10/2010 e Rock Band 4 06/10/2015. A própria fonte confirma os cortes:
- a DLC anterior a 26/10/2010 toca no RB1, RB2 e RB3, e a posterior só no RB3;
- tudo a partir de 06/10/2015 é exclusivo do RB4.

| Jogo | Músicas | Pacotes | Capítulos | Plataformas (da fonte) |
|---|---|---|---|---|
| Rock Band | 207 | 55 | 2007, 2008 | Xbox 360, PS3. O RB1 de Wii não aceita DLC. |
| Rock Band 2 | 934 | 199 | 2008, 2009, 2010 | Xbox 360, PS3, Wii. No Wii, a partir de jan/2009. |
| Rock Band 3 | 665 | 162 | 2010, 2011, 2012, 2013, 2015 | Xbox 360, PS3, Wii. 2015 tem só as 6 avulsas de jan–mar. |
| Rock Band 4 | 1094 | 434 | 2015 a 2024 | PS4, Xbox One |

São 2901 linhas na fonte e 2900 músicas.

**Tratamento das linhas:**
- **Descartada:** "Bad Catholics" (The Barbazons), que aparece duas vezes, a 2ª como relançamento de
  promoção. Ficou registrada em `unverified` no RB4.
- **Mantidas:** "Working Man" (Rush), em cover (jan/2008) e "Vault Edition" (jul/2008), porque são
  versões diferentes.
- **Ignorados:**
  - uma linha-modelo dentro de um comentário HTML ("Song Title / Artist");
  - uma célula com "||" no começo;
  - `<nowiki>[</nowiki>` no título "[&] Delinquents".
- **Sem conflito de data** em nenhuma página.
- **Versões:** a do título vai para `version`. Os casos são "(Cover Version)" (normalizada para
  `cover`, 21 músicas), "(Rock Band Re-Record)", "[Original Version]", "(Live)" e "(RB3 Version)",
  entre outras.

**Desempenho.** Com a DLC inteira do RB4, `buildCampaignFromGameCareer` levava 1,7 s, porque
`addSong` clona o documento a cada música e o custo é quadrático. Ele roda só ao criar, mas no
processo principal. Mudanças:
- `addSongs` (`packages/core/src/career/ops.ts`) põe as músicas de um tier numa edição só;
- o build passou a usar `addSongs` e agora leva 64 ms;
- `addSong` não mudou.

Medidas no app de captura (dados de demonstração):
- a tela do RB4 abre até a seção DLC em ~130 ms, com 10 anos e 434 pacotes;
- marcar "Incluir DLCs" responde em ~150 ms.

**Testes:**
- `npx vitest run`: 34 arquivos, 494 testes passando.
- `YCS_NO_FIXTURES=1 npx vitest run`: 364 passando.
- `npm run typecheck`: sem erros.
- `npm run catalog:check`: 21/21.

Testes novos:
- contagens dos 4 jogos;
- todo pacote dentro da sua era;
- o RB4 com toda a DLC, nas regras "desde o início" e "depois da carreira" e por músicas e por
  estrelas: alcançável e sem erro de validação;
- `addSongs` igual a `addSong` em laço, inclusive com o Id novo da música repetida.

**Limitações:**
- as listas não foram conferidas nos jogos;
- datas do Wii e disponibilidade por plataforma de cada música não foram conferidas;
- o Rock Band Network ficou de fora, exceto as faixas que as tabelas anuais listam (relançadas no RB4);
- sem teste humano no YARG.
