# Relatório — Fase 0 + Fase 1 (núcleo sem UI)

**Data:** 11/12/2026 · **Estado:** núcleo implementado e testado; UI ainda não iniciada; **compatibilidade in-game não confirmada** (falta o teste humano abaixo).

## Como reproduzir

```powershell
npm install
npm run typecheck
npm test                                   # 79 testes, usa fixtures/ (privadas, fora do git)
npm run ycs -- inspect fixtures/TOP-final.preset
npm run ycs -- library fixtures/songs.json --artist "twenty one pilots"
npm run ycs -- resolve fixtures/TOP-v4.1-before-fixes.json --library fixtures/songs.json --refs fixtures/TOP-final.preset
npm run ycs -- diff fixtures/TOP-v4.1-before-fixes.json fixtures/TOP-v4.1-trench-fix.json
npm run ycs -- export fixtures/TOP-final.preset --out tmp/TOP-copia-teste.preset --new-ids --name "TOP Teste Career Studio" --library fixtures/songs.json --refs fixtures/TOP-final.preset
```

## Testes (79, todos passando)

| Área | O que prova |
|---|---|
| Integridade | SHA-256 das fixtures confere com `manifest.json`. |
| Round-trip JSON | Os 3 JSONs reais são reserializados byte a byte; variantes CRLF e BOM preservadas. |
| ZIP | `TOP-final.preset` relido e reempacotado: `preset.json` idêntico e `background.png` com o mesmo SHA-256 (1600×1440, RGB); a ordem das entradas é mantida; campos desconhecidos sobrevivem a edição e reempacotamento. |
| Segurança | Rejeita JSON renomeado para .preset, falta de `preset.json`, subpasta, travessia (`..`), caminho absoluto, letra de unidade, `\`, duplicatas (também por caixa), CRC errado, criptografia, tamanho acima do limite, JSON inválido, arquivo truncado e mídia ausente. |
| Contratos | Nome instalado `Rock_Band__Twenty_On.5924acf4.json`; Id do editor bate 6/40; ShortName `"1020145"` continua string. |
| Validação | Type errado, enum desconhecido, GUID duplicado ou vazio, tupla incompleta, hash zero, ShortName numérico, música repetida (aviso), requisito inalcançável, playlist não validada (aviso). |
| Regressões | before-fixes + 11 × `setSongIdentity` = **bytes exatos** de trench-fix. trench-fix + Shy Away + textos V5 = **bytes exatos** de TOP-final. O diff mostra só essas mudanças. |
| Propostas | A partir da final: 11 de Trench + Shy Away, todas `3rs` → `customs`. Fairly Local continua `3rs`. |
| Biblioteca | 641 / 609 / 153 / conID 250; TOP 41 entradas / 40 títulos; `chartsAvailable` > 2^53 sem perda; Navigating com 2 candidatos. |
| Resolução | Final com referências: 40/40 resolvidas. Sem referências: todas `manual-unverified`, nunca `resolved`. Caixa diferente em Artist não casa. Sources divergentes → ambíguo. Exportação bloqueada com item não resolvido; liberada só como rascunho explícito. |
| Progressão | 0/10/46/90/102/134/150, 200 estrelas nominais, tudo alcançável; avisos para 100% e para margem baixa. |
| Host | Gravação atômica sem sobra de temporários; não sobrescreve sem flag; recusa as pastas do YARG. |

## Verificação extra com dados reais (somente leitura)

- 15 presets reais do usuário (da pasta de músicas do usuário) + a carreira instalada: todos lidos, todos com round-trip canônico.
- As versões "Tour v2" acusam `song.tuple-incomplete` (Source vazia) — exatamente o problema histórico de V1–V3. A exportação delas é bloqueada.
- Tentar exportar para `...\LocalLow\YARC\...\custom\careers` é recusado; a pasta continuou intacta.

## Limitações reais

- **Não testado no YARG.** Falta importar `tmp/TOP-copia-teste.preset` na Nightly b4472.
- Source **não** pode ser descoberta a partir do `songs.json`; nesta fase vem só de presets de referência (`--refs`) ou de entrada manual (`manual-unverified`). O scanner de `song.ini`/CON/`.sng` ficou para depois.
- `CompletionCount`, playlists, `VenueHint`, `BackgroundImage` e `CompletionBonus` são aceitos, mas ficam marcados como não validados.
- Não existe instalação direta, leitura de progresso nem UI.
- A CLI marca como confirmadas in-game as referências passadas em `--refs`: o usuário responde por elas.

## Resultado do teste humano (11/12/2026, Nightly b4472)

`tmp/TOP-copia-teste.preset` importado pelo menu sem erro. Em Game Modes → Career aparecem o nome "TOP TESTE CAREER STUDIO", a descrição e o fundo. Vessel mostra 0/15 estrelas e as 3 músicas com o artista preenchido (resolvidas). Blurryface pede "Earn 10 more stars to unlock". **Confirmado:** o pacote é aceito, o Id novo não conflita e as 3 músicas visíveis resolvem. **Não confirmado:** as outras 37 músicas, que ficam ocultas até o capítulo desbloquear.

## Teste humano pedido

1. Abrir a Nightly b4472 → Settings → Presets → Preset Type: Career Presets → Import → `tmp/TOP-copia-teste.preset`.
2. Conferir em Game Modes → Career: nome "TOP Teste Career Studio", 7 capítulos, 40 músicas sem artista em branco, fundo visível.
3. É uma cópia com **IDs novos**: não conflita com a campanha em uso nem toca no save dela. Pode ser apagada depois pelo menu de presets.

## Arquivos criados

- Raiz: `package.json`, `tsconfig.base.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`
- `packages/core/src/`: `json/jsonText.ts`, `zip/zip.ts`, `compat/builds.ts`, `preset/{doc,ids,installName,media,package,validate,diff}.ts`, `library/{songsJson,charts,normalize}.ts`, `resolver/resolver.ts`, `career/{ops,progression,readiness}.ts`, `index.ts`, `testing/fixtures.ts`, mais os testes `*.test.ts`
- `packages/host/src/index.ts` (+ teste), `packages/cli/src/index.ts`
- `docs/DISCOVERY.md`, `docs/ARCHITECTURE.md`, este relatório
