# YARG Career Studio

**v0.5.0-alpha.1** · *[Versão em português](README.pt-BR.md)* (the Portuguese README is the full reference; the technical docs in `docs/` are in Portuguese)

**YARG Career Studio** is a Windows app that builds **career modes for [YARG](https://github.com/YARC-Official/YARG)** from the songs you already have.

You lay out the campaign: chapters, songs, and how many stars each chapter needs to unlock the next one. The app creates the `.preset` file that YARG itself imports. Then you play your career inside YARG, with progress saved like any other YARG career.

The app **does not modify YARG** and never touches your YARG profiles, saves or settings. It only **reads** YARG's folders and hands you a file ready to import.

![Campaign shelf](docs/images/en/estante.png)

*Screenshots are from the Portuguese interface; the app is fully available in English.*

## Two ways to use it

<table>
<tr>
<td width="50%" valign="top">

### Build your own career

Create a campaign from scratch with the songs in your library: a band's story in seven chapters, or a tour of your favorite songs.

- Drag songs into chapters and set how many stars each one needs.
- The app checks that the career can be completed.
- Pick the background art for the career menu.
- **Optional:** get help from an AI, including the chatbot you already use (copy and paste, no extra cost).

![Editor: setlist](docs/images/en/setlist.png)

</td>
<td width="50%" valign="top">

### Relive classic game careers

Pick one of **21 Guitar Hero and Rock Band games** (plus Stage Tour), and the app recreates that game's career with the songs you have.

- See right away how much of the career your library covers.
- Missing songs? **Find and install the missing charts** without leaving the app.
- Create the full campaign (Faithful mode) or one with only what you have (Adapted mode).
- These are fan recreations, with the sources listed for each game.

![Game Careers](docs/images/en/carreiras.png)

</td>
</tr>
</table>

## How it works, in 5 steps

1. **In YARG**, export your song list: **Settings › File Management › Export Songs**. This creates `songs.json`.
2. **In Career Studio**, import that file under **Library**. The app also reads your song folders, without changing anything, to identify each chart the same way YARG does.
3. **Build a career** in the editor, or **recreate a game's career** under **Game Careers**.
4. Click **Export .preset**.
5. **In YARG**, import it in **Settings › Presets › Career Presets › Import** and play.

> Tested in-game (YARG Nightly b4472): a campaign made in the app was imported into YARG, its first chapter was played, and the next chapter unlocked through the requirements set in the app.

## Installing

**Requirements:** Windows 10 or 11 (64-bit) and YARG installed.

Download from the [releases page](https://github.com/MatDevBR/yarg-career-studio-releases/releases):

- **Installer** (`YARG-Career-Studio-Setup-<version>.exe`): installs for your user only, with no admin rights, and adds shortcuts.
- **Portable** (`YARG-Career-Studio-<version>-portable.exe`): a single file, no installation, no self-update.

The published installer may be older than this version. To get everything described here, run from source.

The executables are **not signed**, so Windows SmartScreen may warn you the first time. Click **More info › Run anyway**.

Your data lives in `%APPDATA%\YARG Career Studio`. Updating or uninstalling the app **does not delete** it.

**Updates:** the installed app checks for updates when it opens; you can turn this off. Downloads are verified before installing, and your data is backed up on the first launch of each new version.

**Language:** Brazilian Portuguese or English, in **Settings › Idioma / Language**.

## What each part does

### Shelf
Your campaigns are shown as game covers with chapters, songs, stars and readiness. From here you can create, import (`.preset`), duplicate, export and remove campaigns.

### Library
Imports the `songs.json` exported by YARG and **tracks that file**: when you run Export Songs again and save over it, the app reloads the library by itself. It also reads your song folders, **read-only**, to find each chart's "Source", which YARG uses to recognize songs, following YARG's own rules.

### Game Careers
Recreates the careers of 21 games with the songs you have.

| Game page | Finding a missing chart |
|---|---|
| ![Game page](docs/images/en/carreira-jogo.png) | ![Find chart](docs/images/en/buscar-chart.png) |

- **Games:** Guitar Hero (GH1 to Warriors of Rock and GH Live), Rock Band (Rock Band to Rock Band 4, Lego, The Beatles and Green Day) and Stage Tour.
- **Library check:** the percentage found, each song's status, and whether the chart has the instrument you want to play. Doubtful matches (live, remaster, cover…) are **never** picked automatically.
- **Faithful mode:** requires every required song.
- **Adapted mode:** leaves missing songs out, accepts substitutes and adjusts requirements. The career can always be completed.
- **DLC:** 11 games (GH2, GH3, World Tour, GH5, Warriors of Rock, Band Hero, Rock Band 1–4 and The Beatles: Rock Band) also list their downloadable songs, pack by pack. If you want, they go in as separate chapters, one per year, unlocked from the start or after the career. Missing DLC never blocks creation.
- **Covers:** optional, from SteamGridDB with your own free key, or an image of your own.
- **What ships with the app:** templates are local files with **no songs, charts or images**. Each game lists its public sources and what could not be confirmed. See [docs/GAME-CAREERS.md](docs/GAME-CAREERS.md) (Portuguese).

### Finding missing charts
When a song is missing, the app can search [Chorus Encore](https://www.enchor.us), as an optional client of its public API for community charts, and installs the chart you pick.

![Complete campaign](docs/images/en/completar-campanha.png)

- **Find:** searches for one song. Results show the confidence, instruments, charter and origin.
- **Complete campaign:** searches for every missing song at once. Only high-confidence suggestions are pre-selected, and nothing is downloaded until you click **Install**.
- **One folder per game or campaign:** each set of charts goes into its own subfolder. A chart you already have is not downloaded again.
- **Download queue:** progress, cancel, retry and **undo**.
- **After installing:** the campaign can already be exported, with a warning. Before playing, refresh your songs in YARG. Until the new `songs.json` arrives (saved over the tracked one), the song shows as "installed, waiting for YARG".
- **RhythmVerse:** the "Search on RhythmVerse" button only opens the site in your browser. The site offers no access for apps, so nothing is downloaded from it.
- **Off by default:** turn it on in **Settings › Chart sources**. Details are in [docs/CHART-SOURCES.md](docs/CHART-SOURCES.md) (Portuguese).

### Campaign editor
**Overview** (name, description, career-menu art with a preview), **Setlist** (drag and drop), **Progression** (the star journey and each chapter's requirement) and **Review** (readiness, unresolved songs and changes). It has undo/redo and saves automatically.

### Export and share
- **Export:** produces a `.preset` in YARG's exact format. IDs and unknown fields are preserved, so editing never breaks your progress.
- **Share with the right charts:** next to the `.preset`, the app can write a `.chart-sources.json` file listing the charts you installed through the app. Whoever receives both files can find **the same charts** in one click. The file holds no songs, paths or personal data.

### Optional AI
Builds a campaign from an artist's songs, either through any chatbot (copy and paste) or with your own API key (Anthropic, OpenAI or Google), stored encrypted by Windows. The AI only chooses songs that **exist in your library**, and you review everything before it is created. Without AI, the whole app works offline.

## Privacy, safety and rights

- **YARG's folders are read-only:** the app never writes to YARG's profiles, saves, bindings or installed careers.
- **Your progress is kept:** editing a campaign preserves its IDs.
- **API keys:** stored encrypted, never fully shown, and never included in exports or logs.
- **No content distribution:** the app does not distribute songs, charts or art. Chart search downloads only what you choose, from Chorus Encore's official server. Charts are community uploads, so downloading and using them is your choice. When Encore says a chart comes from a game, the app only shows it as a notice and never ranks it above the others. See [Rights](docs/CHART-SOURCES.md#direitos) (Portuguese).

## Known limitations

- **Game Careers:** unlocking by completed songs ("As in the game") has not been tested in-game. Some structures are adapted or reconstructed, and the Stage Tour setlist is partial. DLC lists come from Wikipedia tables and were not checked in the games. Rock Band 1–4 DLC is split by era: each game lists the DLC released while it was the latest one.
- **No Play button yet:** YARG has no command to open a career directly, so for now you export and import in YARG.
- **Executables:** not signed. The portable version does not update itself.
- **Portuguese only:** the CLI (`ycs`) and the technical documentation.

## Running from source

```cmd
npm install
npm run app            :: development mode (separate data folder, DEV badge)
npm run app:dist       :: build the installer and portable exe
npm test               :: 489 tests, no network (360 without the private fixtures)
npm run typecheck
npm run catalog:check  :: validates the Game Careers templates
```

## Support

YARG Career Studio is free and open source, and it will stay that way: no paid version, locked features or ads. If you'd like to support its development, you can do so voluntarily through [GitHub Sponsors](https://github.com/sponsors/MatDevBR). Contributions support the software, not songs or charts.

## License

[MIT](LICENSE), except a few files that reproduce logic from YARG/YARG.Core and are under LGPL-3.0 (see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)). The license covers only this project's code. YARG, songs, charts and art belong to their owners.

## Disclaimer

An independent, unofficial project with no affiliation with YARG, Harmonix, Activision, Neversoft, Chorus Encore, RhythmVerse or the brands mentioned. Game Careers are fan recreations. The app does not distribute songs, charts or art. YARG is licensed under LGPL v3.
