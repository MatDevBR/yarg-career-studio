# Fase 0 — Contratos verificados do YARG

**Data:** 11/12/2026 · **Build alvo:** YARG Nightly **b4472** (confirmada no `Player.log`: `YARG b4472 (6eeb988a)`).

Fontes:
- YARG `6eeb988a58fa815ee35b2fa282892e23628e9bfa` (branch `dev`), YARG.Core (submódulo) `0ddc66675b13b7abe514ab0e8c966407390d971f`.
- Inspeção **somente leitura** da instalação local (`%USERPROFILE%\AppData\LocalLow\YARC\YARG\nightly`) e de 15 presets reais do usuário.
- Fixtures em `fixtures/`.

Legenda: **V-código** = lido no código-fonte no commit acima · **V-arquivo** = observado em arquivo real · **H** = hipótese, não confirmada.

## 1. Formato do preset de carreira

| Item | Estado | Detalhe |
|---|---|---|
| Serializador | V-código | Newtonsoft.Json, `Formatting.Indented` (`Assets/Script/Settings/Customization/CustomContent.cs`). Nulls são escritos. |
| Enums como string | V-código | `[JsonConverter(typeof(StringEnumConverter))]` em `Assets/Script/Career/CareerTier.cs` / `CareerSong.cs`. |
| `CompletionMode` | V-código | `SingleSong`, `FullTierPlaylist`, `FullCareerPlaylist` |
| `UnlockType` | V-código | `StarCount`, `CompletionCount` |
| `CompletionBonus` | V-código | `None`, `Image`, `Sound`, `Video` |
| `VenueSize` | V-código | `NotSpecified`, `Starter`, `Small`, `Medium`, `Large`, `Epic` |
| `Identifier` | V-código | `SongId`, `SongHash`, `ShortName`, `SongTuple` |
| `SongHash` | V-código | 40 hex maiúsculos; forma antiga `{"HashBytes": base64}` ainda aceita na leitura. Hash zero = não identifica. |
| Raiz | V-código + V-arquivo | `Title, Description, BackgroundImageName, Source, Version, Name, Id, Type, Tiers`; `Type="Career"` ao salvar. |
| Texto | V-arquivo | `JSON.stringify(v, null, 2)` reproduz byte a byte os 15 presets reais. Exports feitos pelo YARG usam **CRLF**; os gerados externamente, LF. Ambos são lidos. |
| `Title` | V-arquivo | O próprio editor grava `null` (preset do usuário exportado pelo YARG). |
| `VenueHint` | V-arquivo / H | Valores reais observados: `"Venue/TunnelTrip"`, `"Venue/Church"`, `"Venue/MagiaAlliance"`, `"Venue/OutdoorConcert"`, `"Venue/Festival"`. Efeito in-game **não** verificado. |

## 2. Resolução de músicas em jogo (`CareerSong.GetSongEntry`)

- **SongTuple** (`FindSongByTuple`): retorna nulo se qualquer campo for vazio. `Source` é buscada em `SongContainer.Sources` com `SortString` → **sem diferenciar maiúsculas e acentos**. Depois `Artist`, `Title` (= `song.Name`) e `Charter` são comparados com `==` de string → **exato, ordinal, case-sensitive**. Várias correspondências → avisa no log e usa a primeira.
- `SongEntry.Source` = id bruto da origem nos metadados; em CON vem do DTA, com `ugc` mapeado para `"customs"` (explica `3rs` → `customs` em Trench/Shy Away).
- **ShortName**: `SongsByShortName[ShortName]`, dicionário exato; chave = `song_id` do DTA (só CON). **Não** é o `conID` do export (que é `SubName`). Ex.: Stressed Out `conID="stressedout"`, ShortName `"1020145"`.
- **SongHash**: `SongsByHash[hash]`. **SongId**: `SongsByGuid`, com fallback por MD5 do hash.
- **H:** a Source de charts `song.ini` provavelmente vem da tag `icon` (Car Radio: `icon = ccc` ↔ Source `ccc`), e `"Unknown Source"` (Redecorate) parece ser o valor padrão quando não há origem. Confirmar em YARG.Core antes de usar num scanner.

## 3. IDs gerados pelo editor

`Id` de entrada criado pelo editor = `new System.Guid(MD5(UTF8(...)))`, com a ordem de bytes do .NET:
- SongTuple: `"{Artist} - {Title} - {Source} - {Charter}"`; ShortName: o próprio texto; SongHash: MD5 dos bytes do hash.
- **Verificado na fixture:** 6/40 entradas batem exatamente (Holding on to You, Stressed Out, Ride, Fairly Local, Lane Boy, Redecorate — as re-selecionadas no editor). As demais conservam IDs de versões anteriores, que continuam válidos.
- Consequência: o Id é opaco; não validar a versão do GUID.

## 4. Import, export e instalação

- **Export:** ZIP com `preset.json` + cada mídia gravada **pelo próprio nome de arquivo** (`BackgroundImageName`, `MediaFilename` dos tiers). Não existe nome fixo.
- **Import pela interface:** lê `preset.json`, rejeita `Type != "Career"` e **rejeita Id já instalado**. Atualizar uma campanha já instalada pela interface exige removê-la antes — perigoso para o save (o save usa o mesmo Id, então provavelmente sobrevive, mas não foi testado).
- **Instalação em disco:** `<dados>/custom/careers/<nome>.<id[0..8]>.json` + pasta homônima com as mídias. Regra do nome (`GetFileNameForPreset`): corta em 20 caracteres, troca `[^a-zA-Z0-9]` por `_`, acrescenta `.<8 primeiros do Id>.json` → `Rock_Band__Twenty_On.5924acf4.json` (V-arquivo).
- `<dados>` = `persistentDataPath/nightly` em Nightly, exceto com `-persistent-data-path`.
- A pasta é **varrida recursivamente na inicialização**: um arquivo colocado ali é carregado. Nome fora do padrão é renomeado; Id duplicado é ignorado com aviso; arquivo inválido é registrado no log e pulado. Há `FileSystemWatcher` só com a aba Presets aberta.

## 5. Saves (`scores/scores.db`, sqlite-net)

Tabelas `CareerSaves(CareerId, CareerVersion, CreatedAt, LastPlayedAt, CompletedAt, IsDeleted)`, `CareerSaveProfiles(CareerSaveId, ProfileId)`, `CareerSongCompletions(CareerSaveId, CareerId, TierId, TierIndex, CareerSongId, SongIndex, SongChecksum, GameRecordId, BandStars, BandScore, CompletedAt, Source)`, `CareerTierProgress(CareerSaveId, TierId, TierIndex, UnlockedAt, CompletedAt, UnlockSeen, CompletionBonusSeen)`. Esquema conferido no banco local, somente leitura. Datas em *ticks* do .NET (> 2^53: ler como BigInt).

- O save é encontrado por `CareerId` + o **conjunto exato** de perfis ativos que não são bots (`CareerMenu.FindSaveId` → `members.SetEquals`). Isso explica o caso do GameSir.
- O progresso referencia `TierId` e `CareerSongId` → **preservar IDs é obrigatório**. **H:** mover uma música entre capítulos numa campanha já jogada pode afetar o progresso exibido (também usa `TierIndex` e `SongIndex`).
- `CareerCompletionSource { SingleSong=0, FullTierPlaylist=1, FullCareerPlaylist=2, DebugGrant=3 }`.

## 6. Linha de comando do YARG

`Assets/Script/Persistent/CommandLineArgs.cs` reconhece apenas: `-offline`, `-verbose-replays`, `-lang <código>`, `-download-location <caminho>`, `-persistent-data-path <caminho>`.
**Não há argumento nem deep link para abrir uma carreira.** (Não foi possível buscar em todo o repositório; nenhum nome de arquivo sugere esquema de URL.) A abertura direta continua sendo investigação da Fase 3.

## 7. Export Songs (`songs.json`)

`Assets/Script/Song/Exporters/OuvertExport.cs`: `Formatting.Indented`, `NullValueHandling.Ignore`; `Playlist` é omitida quando é "Unknown Playlist"; `songlength` em ms; `conID` = `RBCONEntry.SubName`.
`chartsAvailable`: bit = `instrumentId * 6 + dificuldade`, com instrumentId 0 FiveFretGuitar, 1 FiveFretBass, 2 FiveFretRhythm, 3 FourLaneDrums, 4 FiveLaneDrums, 5 ProDrums, 6 Keys, 7 ProKeys, 8 Vocals, 9 Harmony, e dificuldade 0 Beginner … 5 ExpertPlus. Em Vocals/Harmony o byte guarda **sub-trilhas**, não dificuldades. Há valores acima de 2^53 (ex.: `54463173544904671`): ler como BigInt.

## 8. Perfis e visual (somente leitura)

- `profiles/profiles.json`: lista de perfis (`Version: 12`) com referências por GUID: `EnginePreset`, `ThemePreset`, `ColorProfile`, `CameraPreset`, **`HighwayPreset`**, `RockMeterPreset`. O perfil "Bateria" aponta para a highway personalizada `4cfbb9ae-…`.
- Highway instalada: `custom/highwayPresets/Copy_of_Default.4cfbb9ae.json` + pasta com `background.png` e `side.png`; `Type: "HighwayPreset"`, cores como RGBA hex, `BackgroundImage`/`SideImage` com nome de arquivo.
- Pastas de músicas: `settings.json` → `SongFolders`. Biblioteca local: 392 `song.ini`, CONs (STFS) e 2 `songs.dta`.

## 9. Pendências (não prometer)

Source de `song.ini`/`.sng` para um scanner; semântica de CompletionCount e das playlists; efeito de VenueHint/BackgroundImage/CompletionBonus; atualizar no jogo uma campanha instalada sem perder o save; abertura direta da carreira; esquema da highway por versão; atalhos da Steam.

## 10. Como o YARG calcula Source/Artist/Title/Charter (scanner local)

Fonte: YARG.Core `0ddc666` (SongMetadata.FillFromIni, IniSubEntry, DTAEntry, SongEntry.RBCON.ParseDTA, CONFile, SngFile, RichTextUtils) e YARG `6eeb988a` (OuvertExport).

- **song.ini**: seção `[song]` sem diferenciar caixa; chaves em minúsculas; última ocorrência vence; valor = resto da linha, sem os caracteres finais ≤ 32.
  - Source = `icon`; sem `icon` ou vazio → `"Unknown Source"` (explica Redecorate).
  - Charter = `charter` se a chave existe (mesmo vazia); `frets` só sem `charter`. Padrões: `Unknown Name/Artist/Charter`.
  - Sem `name` não é música. `notes.chart [Song]` completa Name/Artist/Charter ausentes ou vazios.
  - Texto: BOM UTF-16/32; senão UTF-8 estrito com fallback Latin-1.
- **Rich text**: valores de ini/.sng passam por `ReplaceColorNames` (`<color=orange>` → `<color=#ffa500>`, tabela de 22 cores, sensível a caixa). **O jogo compara a SongTuple com esse texto**, mas o **songs.json** sai com `StripRichTextTags` (sem tags). Ex.: GH Warriors of Rock `charter=<color=orange>Neversoft</color>` → tupla `"<color=#ffa500>Neversoft</color>"`, export `"Neversoft"`.
- **CON / songs.dta**:
  - name/artist/author decodificados pela tag `encoding` (padrão: UTF-8 estrito → Latin-1), com `\q` → `"`. Sem `author`, vale o comentário `;Song authored by X`.
  - `game_origin`: `#ifdef CUSTOMSOURCE x …` → `x`; outro `#ifdef` → `customs`; `ugc`/`ugc_plus` → `customs`, salvo se o nó começa com `UGC_`. Sem `game_origin` → `Unknown Source`.
  - `song_id` = ShortName (texto).
- **STFS/CON**: assinatura `CON `/`LIVE`/`PIRS`; tabela em 0x37C/0x37E; blocos de 0x1000 a partir de 0xC000, seções de 170 blocos (fórmula `CalculateBlockLocation`); arquivo `songs/songs.dta` com caminho exato. **Qualquer arquivo** é testado pela assinatura: há CON salvo como `Novo atalho.lnk` na biblioteca do usuário.
- **Pastas**: song.ini + notes.mid/.midi/.chart = música, e as subpastas não são varridas; pasta `songs` com `songs.dta` = CON extraído; `.sng` por extensão.

**Verificação na biblioteca real (11/12/2026, somente leitura):**
- 420 song.ini, 286 músicas em CON, 2 em CON extraído; 0 erros; ~0,6 s.
- 629/641 charts do songs.json resolvidos. Os 12 restantes são **duplicatas reais**: mesma música em duas pastas com Sources diferentes; o songs.json não diz qual é qual, e o usuário escolhe.
- Concordância com as 39 tuplas confirmadas do piloto: **37 iguais**, 2 divergentes:
  - **The Outside**: arquivo `ugc_plus` → `customs`; a campanha usa `3rs`.
  - **Overcompensate**: `icon = hoph2o`; a campanha usa `ccc`.

  Pelas regras do código, os valores da campanha não deveriam resolver. **H:** essas duas nunca foram conferidas no jogo (capítulos bloqueados). A conferir no editor de carreira do YARG.

**Hierarquia de evidências** no app: confirmado no jogo / editor (3) > pasta local (2) > manual (1). Divergências aparecem como aviso; uma entrada contrariada só pela pasta, sem evidência mais forte, fica "não resolvida", com a correção proposta.
