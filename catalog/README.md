# Catálogo do Game Careers

Templates JSON que recriam a carreira de jogos de ritmo no YARG Career Studio, como **recriações não
oficiais**. Cada arquivo guarda só a estrutura pesquisada: tiers, ordem, títulos, artistas, encores,
bônus, regras de desbloqueio e as fontes. **Não há músicas, áudio, charts nem imagens aqui.**

```
catalog/
  games/<franquia>/<id>.json        um jogo por arquivo (guitar-hero, rock-band, other…)
  schema/game-career.schema.json    ajuda de edição (o validador oficial é o do app)
```

| Template | Carreira | Estrutura |
|---|---|---|
| `guitar-hero/guitar-hero-2005.json` | Guitar Hero: carreira de guitarra, 6 tiers + bônus | original |
| `guitar-hero/guitar-hero-ii.json` | Guitar Hero II: carreiras de PS2 e Xbox 360, 8 tiers com encores + bônus | original |
| `guitar-hero/gh-encore-rocks-the-80s.json` | Encore: Rocks the 80s: 6 tiers com encores | original |
| `guitar-hero/gh3-legends-of-rock.json` | Guitar Hero III: carreira solo de guitarra, 8 tiers + bônus + TTFAF | original |
| `guitar-hero/gh-aerosmith.json` | Aerosmith: 6 capítulos com bandas de abertura, encores, batalha e The Vault | original |
| `guitar-hero/gh-world-tour.json` | World Tour: shows das carreiras de guitarra e de banda | original |
| `guitar-hero/gh-metallica.json` | Metallica: carreira de banda (PS3/360 e PS2/Wii) | original (ordem dentro do tier não confirmada) |
| `guitar-hero/gh-smash-hits.json` | Smash Hits: locais das carreiras de guitarra e de banda | original |
| `guitar-hero/guitar-hero-5.json` | Guitar Hero 5: 14 locais, por estrelas | original |
| `guitar-hero/band-hero.json` | Band Hero: 11 locais, por estrelas | original |
| `guitar-hero/gh-van-halen.json` | Van Halen: locais das carreiras de guitarra e de banda | original (regra de desbloqueio não confirmada) |
| `guitar-hero/gh-warriors-of-rock.json` | Warriors of Rock: Quest Mode, um capítulo por personagem | original |
| `guitar-hero/guitar-hero-live.json` | Guitar Hero Live: sets do modo GH Live | reconstruída (ordem dos sets não confirmada) |
| `rock-band/rock-band.json` | Rock Band: setlist do disco em ordem cronológica | adaptada |
| `rock-band/rock-band-2.json` | Rock Band 2: setlist do disco em ordem cronológica | adaptada |
| `rock-band/lego-rock-band.json` | Lego Rock Band: modo história em 7 tiers | original (ordem dentro do tier não confirmada) |
| `rock-band/the-beatles-rock-band.json` | The Beatles: Rock Band: modo história por local e fase | reconstruída |
| `rock-band/green-day-rock-band.json` | Green Day: Rock Band: sets por local, todos liberados | reconstruída |
| `rock-band/rock-band-3.json` | Rock Band 3: setlist do disco em ordem cronológica | adaptada |
| `rock-band/rock-band-4.json` | Rock Band 4: setlist do disco em ordem cronológica | adaptada |
| `other/stage-tour.json` | Stage Tour: músicas confirmadas até 04/11/2026, em shows | adaptada (setlist parcial) |

**DLC:** 11 jogos trazem as músicas baixáveis documentadas (bloco `dlc`), que o usuário pode incluir
como capítulos à parte, um por ano de lançamento:

| Template | DLC | Fonte |
|---|---|---|
| `guitar-hero/guitar-hero-ii.json` | 24 músicas, 8 pacotes (só Xbox 360) | Wikipedia, List of songs in Guitar Hero II |
| `guitar-hero/gh3-legends-of-rock.json` | 68 músicas, 23 pacotes | Wikipedia, List of songs in Guitar Hero III |
| `guitar-hero/gh-world-tour.json` | 158 músicas, 54 pacotes | Wikipedia, List of songs in Guitar Hero World Tour |
| `guitar-hero/guitar-hero-5.json` | 164 músicas, 52 pacotes | Wikipedia, List of songs in Guitar Hero 5 |
| `guitar-hero/gh-warriors-of-rock.json` | 84 músicas, 14 pacotes | Wikipedia, List of songs in Guitar Hero: Warriors of Rock |
| `guitar-hero/band-hero.json` | 9 músicas, 3 pacotes (o resto é a biblioteca do GH5) | Wikipedia, Band Hero |
| `rock-band/the-beatles-rock-band.json` | 29 músicas, 4 pacotes | Wikipedia, List of songs in The Beatles: Rock Band |
| `rock-band/rock-band.json` | 207 músicas, 55 pacotes (20/11/2007 a 13/09/2008) | Wikipedia, <ano> in downloadable songs for the Rock Band series |
| `rock-band/rock-band-2.json` | 934 músicas, 199 pacotes (14/09/2008 a 25/10/2010) | idem |
| `rock-band/rock-band-3.json` | 665 músicas, 162 pacotes (26/10/2010 a 05/10/2015) | idem |
| `rock-band/rock-band-4.json` | 1094 músicas, 434 pacotes (06/10/2015 a 25/01/2024) | idem |

Os outros jogos não têm DLC documentada nas fontes usadas. A biblioteca de DLC do Rock Band 1 a 4 é
compartilhada; cada jogo lista a DLC lançada enquanto era o mais recente (pela data de lançamento
norte-americano do jogo seguinte).

**Para adicionar um jogo:** crie um arquivo novo aqui, sem mudar código, e rode:

```cmd
npm run catalog:check
npm test
```

O guia completo, com as regras de fidelidade, os campos, os requisitos e o que o YARG não reproduz,
está em [docs/GAME-CAREERS.md](../docs/GAME-CAREERS.md).
