# Game Careers: como funciona e como adicionar um jogo

O **Game Careers** (Carreiras de jogos) recria a carreira de jogos de ritmo, como Guitar Hero, Rock
Band e outros, a partir de **templates locais em JSON**. O app compara o template com a sua
biblioteca do YARG e cria uma campanha comum na estante. Depois disso, a campanha se edita, exporta e
joga como qualquer outra.

As recriações são **não oficiais**. Os templates guardam só a estrutura pesquisada: nomes de tiers,
ordem, títulos, artistas, encores, bônus e regras de desbloqueio. **Nenhum template inclui músicas,
áudio, charts ou imagens**, e nada é baixado.

Os 21 jogos incluídos, com o tipo de estrutura de cada um (original, reconstruída ou adaptada), estão
listados em [catalog/README.md](../catalog/README.md).

## Onde ficam os templates

| Origem | Pasta | Observação |
|---|---|---|
| Embutidos (vêm com o app) | `catalog/games/<franquia>/<id>.json` no código; `resources/catalog/games` no app instalado | Revisados e testados a cada `npm test`. |
| Seus | `<pasta de dados>/studio/catalog/games/**/*.json` (botão **Pasta de templates** na tela) | Carregados ao abrir a tela ou em **Recarregar**. |

Um template com problema aparece em "Templates com problema", com a lista de erros, e é ignorado sem
derrubar o app. Se um template seu tiver o mesmo `id` de um embutido, o embutido vale e o seu aparece
como problema.

### Capas

Os templates não trazem imagens. A capa de cada jogo vem de um destes caminhos:

- **Busca automática** (com a chave do SteamGridDB configurada e a opção ligada, que é o padrão): ao
  abrir Carreiras de jogos, o app busca cada jogo **sem capa** pelo título.
  - Usa o resultado com o mesmo nome (ignorando maiúsculas, pontuação, ™/® e um "The" no início),
    preferindo um jogo verificado. Se nenhum tiver o mesmo nome, usa o primeiro resultado e marca a
    capa com "confira se é o jogo certo".
  - Aplica a capa mais bem avaliada; se o download falhar, tenta as duas seguintes.
  - Nunca troca uma capa existente, seja escolhida ou importada.
  - Uma capa removida pelo usuário não volta sozinha. Jogos sem resultado não são buscados de novo,
    até a opção ser desligada e ligada outra vez.
  - Um erro de chave ou de rede interrompe a busca, que só tenta de novo quando o usuário pedir.
  - A preferência e essa memória ficam em `studio/catalog/covers-auto.json`.
- **Buscar no SteamGridDB**, na tela do jogo: o usuário pesquisa o jogo, escolhe o resultado certo e clica numa das capas
  da comunidade. Só então a imagem é baixada.
- **Importar arquivo:** um PNG ou JPEG do computador, até 20 MB.

As duas ficam em `studio/catalog/art/<id>.png|jpg` e, a partir daí, funcionam offline. Uma capa do
SteamGridDB ganha um arquivo `<id>.json` ao lado, com o crédito: autor, id da capa e id do jogo no
SteamGridDB. O crédito aparece embaixo da capa. Importar um arquivo ou remover a capa apaga esse
arquivo. A capa escolhida vira o fundo das campanhas criadas depois.

**Chave do SteamGridDB.** A API exige uma chave pessoal: sem chave, ela responde HTTP 401. Por isso o
app não traz nenhuma chave embutida e cada usuário usa a sua.
- O usuário gera a chave grátis em https://www.steamgriddb.com/profile/preferences e cola em
  Configurações › Capas de jogos, ou direto no diálogo de busca.
- A chave fica criptografada pelo Windows (`safeStorage`/DPAPI, em `secrets.bin`, no mesmo lugar
  das chaves de IA). Ela nunca chega à interface, às exportações nem às mensagens de erro.
- Só o termo pesquisado e a chave vão para o SteamGridDB. A rede roda no processo main; as miniaturas
  chegam à tela como `data:` URLs, então a CSP da interface não muda.

**O que foi conferido da API.** A página oficial da documentação só carrega no navegador, então o
contrato vem do cliente oficial
[SteamGridDB/node-steamgriddb](https://github.com/SteamGridDB/node-steamgriddb) (`src/index.ts`)
e da crate [steamgriddb_api 0.3.1](https://docs.rs/crate/steamgriddb_api/0.3.1):
- base `https://www.steamgriddb.com/api/v2`, com `Authorization: Bearer <chave>`;
- busca em `GET /search/autocomplete/{termo}`;
- capas em `GET /grids/game/{id}`, com `dimensions=600x900,342x482,660x930`,
  `mimes=image/png,image/jpeg`, `nsfw=false` e `humor=false`.

O app repete esses filtros do lado dele: só retrato, só `https`, só PNG ou JPEG conferido pelos
bytes, limite de 20 MB e as 24 capas mais bem avaliadas. Os campos citados por só uma das fontes
(`nsfw`, `humor`, `mime`) são opcionais. Limites de requisição, termos de uso para apps e o
domínio das imagens **não foram confirmados**, e o app não presume nenhum deles.

O código está em `packages/services/src/catalog/steamGridDb.ts` (o cliente) e em `coverSearch.ts`
(a chave e a aplicação da capa). `steamGridDbFake.ts` é um SteamGridDB simulado, usado nos testes e no
modo de captura (`YCS_COVERS_FAKE=1`). A exibição continua atrás de `CoverArtProvider`
(`catalogService.ts`).

## Adicionar um jogo, passo a passo

1. **Pesquise antes de escrever.** Use fontes públicas que dá para citar: Wikipedia, o site oficial e
   manuais. Para cada tier, anote o nome, as músicas e a ordem, o encore, a batalha, os bônus e a regra
   de desbloqueio, cruzando duas fontes quando possível.
2. **Copie um template parecido** de `catalog/games/` e troque o `id` (minúsculas, números e hífen;
   único no catálogo).
3. **Preencha só o que a fonte confirma.** O que ficou em aberto vai para `unverified`. Nunca complete
   com suposições: ordem dentro do tier, nomes de palco, requisitos de estrelas, versões regionais.
4. **Registre as adaptações.** Tudo que o YARG não reproduz, ou que você precisou decidir, vai para
   `adaptations`, com o original e o adaptado em PT e EN.
5. **Liste as fontes** em `sources`, com URL `https://`, título e data de acesso (AAAA-MM-DD).
6. **Valide:** `npm run catalog:check` (todos) ou `npm run catalog:check -- caminho\do\arquivo.json`.
7. **Teste no app:** abra **Carreiras de jogos**, confira o relatório da biblioteca e crie em modo
   Adaptado. Para templates embutidos, rode também `npm test`: o teste percorre todos os arquivos de
   `catalog/games/` sozinho.
8. Ao mudar o conteúdo de um template existente, **aumente `revision`**. A campanha criada guarda
   `templateId` e `revision` na origem do projeto.

## Formato (`formatVersion: 1`)

O validador oficial é `parseGameTemplate` em `packages/core/src/catalog/template.ts`. O arquivo
`catalog/schema/game-career.schema.json` ajuda no editor (autocompletar e erros de digitação), e um
teste garante que os enums dele seguem os do código.

```jsonc
{
  "$schema": "../../schema/game-career.schema.json",
  "format": "ycs-game-career",
  "formatVersion": 1,
  "kind": "game-recreation",          // "community" reservado para campanhas da comunidade
  "id": "gh3-legends-of-rock",
  "revision": 1,
  "unofficial": true,                 // obrigatório: recriações são sempre não oficiais
  "game": {
    "title": "…", "shortTitle": "GH3", "franchise": "guitar-hero",   // guitar-hero | rock-band | other | outro id
    "year": 2007, "developer": "…", "platforms": ["…"],
    "platformReference": "qual versão/plataforma o setlist segue",
    "description": { "pt": "…", "en": "…" }
  },
  "art": { "accent": "#c8102e", "coverHint": "…" },   // só cor e dica: nada de imagens
  "careers": [{
    "id": "solo-guitar",
    "label": { "pt": "…", "en": "…" },
    "instrument": "guitar",           // null = banda/qualquer; só informativo e sugestão do alvo
    "platforms": ["…"],
    "unlock": "songs",                // songs → CompletionCount; stars → StarCount
    "structure": "original",          // original | reconstructed | adapted
    "note": { "pt": "…", "en": "…" },
    "tiers": [{
      "id": "t1", "name": "Starting Out Small",
      "venue": "…", "venueSize": "Starter",   // NotSpecified | Starter | Small | Medium | Large | Epic
      "isBonus": false,
      "requirement": { "kind": "start" },
      "note": { "pt": "…", "en": "…" },
      "songs": [
        { "id": "slow-ride", "title": "Slow Ride", "artist": "Foghat" },
        { "id": "rock-and-roll-all-nite", "title": "Rock and Roll All Nite", "artist": "Kiss", "role": "encore" }
      ]
    }]
  }],
  "adaptations": [{ "id": "encores", "original": { "pt": "…", "en": "…" }, "adapted": { "pt": "…", "en": "…" } }],
  "unverified": [{ "pt": "…", "en": "…" }],
  "sources": [{ "url": "https://…", "title": "…", "accessed": "2026-12-12" }]
}
```

### Músicas

| Campo | Uso |
|---|---|
| `id`, `title`, `artist` | Obrigatórios. O `id` é único dentro da carreira. |
| `version` | "Live", "cover", "re-recording"… Só informativo. |
| `originalArtist` | Para covers e regravações: charts do artista original contam como **prováveis**, nunca exatas. |
| `aliases.titles` / `aliases.artists` | Grafias alternativas aceitas como correspondência **exata** (ex.: "Kiss" × "KISS" já é automático; use para nomes realmente diferentes). |
| `year` | Opcional. |
| `role` | `song` (padrão), `encore`, `battle` ou `bonus`. Vai para a descrição da música na campanha. |
| `required` | Padrão `true`, exceto em tiers bônus e `role: bonus`. No modo Fiel, só as obrigatórias bloqueiam. |
| `note` | Texto PT/EN opcional. |

### Requisitos de tier (`requirement`)

O requisito é o **original**, relativo ao jogo. O app converte para o formato do YARG, que usa
`UnlockCriteria` cumulativo na carreira inteira, **depois** de tirar as músicas que faltam.

| `kind` | Carreira | Significado | Como vira no YARG |
|---|---|---|---|
| `start` | qualquer | Liberado desde o início | 0 |
| `previous-tier` (`complete`: `"all"` ou N) | `songs` | Concluir N (ou todas) do tier principal anterior | Critério do anterior + min(N, músicas que sobraram nele) |
| `all-main` | `songs`, só bônus | Concluir a carreira | Total de músicas principais que sobraram |
| `stars-per-song` (`value`) | `stars` | Média de estrelas por música principal anterior | round(valor × músicas anteriores), limitado ao máximo possível |
| `stars` (`value`, `outOfSongs`) | `stars` | Total documentado no jogo | Escalado por músicas anteriores ÷ `outOfSongs`, limitado ao máximo |

O primeiro tier principal precisa ser `start`. Se ele ficar vazio na criação, o próximo passa a
começar liberado, e isso aparece na lista de adaptações.

#### Desbloqueio por estrelas (escolhido na tela)

Nas carreiras por músicas (`unlock: "songs"`: GH1, GH2, GH3, Aerosmith, Rocks the 80s, World Tour,
GH Live, Rock Band 1–4), a tela oferece **"Desbloqueio dos capítulos"**:

- **Por estrelas (padrão):** o requisito é calculado em conclusões, como no jogo, e multiplicado
  por **3**. Vira `StarCount`, com o texto "Junte N estrelas.". "Concluir 4 de 5" vira 12 estrelas,
  ou seja, a folga do jogo continua. `all-main` vira 3 × músicas principais. A DLC "depois da
  carreira" segue a regra de estrelas. O preview avisa a conversão.
- **Como no jogo (por músicas):** `CompletionCount`, como na tabela acima.

O template não muda. Carreiras que já são por estrelas ignoram a escolha. O valor 3 é o mesmo dos
templates por estrelas (Beatles, LEGO). Como 3 ≤ 5 estrelas por música, a carreira continua sempre
possível de completar.

### DLC (`dlc`, opcional)

As músicas baixáveis documentadas do jogo. Nunca fazem parte dos tiers da carreira: o usuário escolhe
se quer incluí-las e quais pacotes.

```jsonc
"dlc": {
  "platforms": ["Xbox 360", "PlayStation 3"],   // onde a DLC saiu, quando a fonte diz
  "note": { "pt": "…", "en": "…" },             // restrições, compatibilidade com outros jogos…
  "packs": [
    { "id": "foo-fighters-pack", "name": "Foo Fighters Pack", "released": "2007-11-08",
      "songs": [ { "id": "dlc-all-my-life", "title": "All My Life", "artist": "Foo Fighters", "year": 2002 } ] }
  ]
}
```

- **`released`:** a data da fonte, `AAAA-MM-DD`. Se a fonte traz duas datas diferentes, use só
  `AAAA-MM` e registre a divergência em `unverified`.
- **Ids:** únicos entre os pacotes e **diferentes dos ids das músicas do disco**, porque as escolhas da
  tela são guardadas por id. Os templates embutidos usam o prefixo `dlc-`.
- **Músicas:** o mesmo formato das músicas da carreira. Na DLC, `required` é sempre falso e `role`
  é ignorado.
- **Um jogo, a sua DLC:** quando a DLC de um jogo também toca em outro (por exemplo, a do World Tour no
  Guitar Hero 5), ela fica listada só no jogo de origem, e a compatibilidade vai para `note`.
  No Rock Band 1 a 4, que dividem uma biblioteca só, o "jogo de origem" é a **era**: cada jogo lista
  a DLC lançada desde o seu lançamento norte-americano até a véspera do seguinte.

**Na criação**, com "Incluir DLCs" marcado:
- os pacotes escolhidos viram **um capítulo bônus por ano de lançamento** ("DLC 2008", "DLC 2009"…),
  depois de todos os tiers do jogo, em ordem de data;
- só entram as músicas que estão na biblioteca. DLC ausente **nunca** bloqueia o modo Fiel, não entra
  na lista "fora da campanha" e não muda a porcentagem do jogo, que tem a sua própria porcentagem;
- uma música de DLC que usaria a mesma chart de uma música do disco fica de fora como repetida;
- **desbloqueio**, escolhido na tela:

| Opção | Carreira por músicas ("Como no jogo") | Carreira por estrelas (ou convertida para estrelas) |
|---|---|---|
| Liberadas desde o início | `UnlockCriteria` 0 | `UnlockCriteria` 0 |
| Depois de terminar a carreira | `CompletionCount` = músicas principais que entraram | `StarCount` = 3 × músicas principais que entraram (adaptação, avisada no preview) |

A lista de ausentes inclui as DLCs dos pacotes escolhidos, marcadas com o nome do pacote.

## O que o YARG não tem (e como os templates tratam)

Conferido na versão suportada, b4472 (`docs/DISCOVERY.md`):

- **Encore:** o YARG libera todas as músicas de um tier juntas. O encore é a **última música do
  tier**, marcada como "Encore" na descrição.
- **Batalhas de chefe:** viram uma música normal do tier, marcada "Batalha (adaptada: tocada como
  música normal)". É preciso ter a chart.
- **Dinheiro, loja, fãs, mapa, recompensas:** não existem. Bônus de loja vira um capítulo bônus
  liberado desde o início.
- **Instrumento fixo:** o YARG não trava o instrumento numa carreira. O instrumento-alvo escolhido na
  tela só serve para conferir se cada chart tem a parte que você quer tocar.
- **`CompletionCount`** (carreiras por músicas): a semântica da contagem ainda **não foi testada no
  jogo**. O validador avisa `unverified.completion-count`.

## Como a biblioteca é conferida

Usa só dados locais: `songs.json`, o scan das pastas e as identificações já confirmadas.

- **Exata (pré-selecionada):** título e artista iguais depois de normalizar maiúsculas, acentos,
  pontuação, apóstrofos e "The" inicial no artista, ou um alias do template.
- **Provável:** igual só depois de tirar parênteses, "- Remastered/Live/…" e "feat.", com o artista
  contido no outro, ou por `originalArtist`.
  - Quando não há exata, a melhor provável **já vem escolhida**, com o selo "Provável: escolhida".
  - O preview lista as escolhidas assim, para você conferir.
  - Para não usar, escolha "— nenhuma —" no seletor.
  - Ela **não** vem escolhida se a chart for a exata de outra música da mesma carreira (ex.: as duas
    "Walk This Way" do GH Aerosmith) ou se já estiver escolhida para outra música. A campanha nunca
    repete uma chart por escolha automática.
- **Várias charts da mesma música:** o seletor lista todas. A primeira é a melhor: identificada, com o
  instrumento e mais instrumentos.
- **Falta identificar:** a chart existe, mas sem a identidade que o YARG usa (SongTuple com Source).
  Escaneie as pastas de músicas na Biblioteca.
- **Ambígua (duplicada):** duas charts com Artist/Title/Charter idênticos. O YARG usaria a primeira
  que encontrar, e a campanha fica com uma pendência para resolver na Revisão.

**Modo Fiel:** só cria se todas as obrigatórias estiverem disponíveis e identificadas.
**Modo Adaptado:** deixa de fora o que falta, aceita substitutas (qualquer chart da biblioteca, na
mesma posição), ajusta os requisitos e remove capítulos vazios. A criação sempre termina com a
checagem de progressão (`analyzeProgression`): se algum tier ficasse impossível de liberar, a campanha
não é criada.

A **lista de ausentes** (.txt ou .csv, UTF-8) traz tier, artista, título, versão, papel, se é
obrigatória e o motivo. Ela serve para você procurar as charts por conta própria.

## Contribuir com um template

- Um arquivo por jogo, em `catalog/games/<franquia>/`.
- `npm run catalog:check` e `npm test` passando.
- Fontes citáveis, sem links para downloads de músicas ou charts.
- No pull request, diga o que veio das fontes e o que ficou em `unverified`.

O campo `kind: "community"` está reservado para campanhas da comunidade, num compartilhamento
futuro. O formato já é o mesmo, sempre por artista e título, nunca por arquivo.
