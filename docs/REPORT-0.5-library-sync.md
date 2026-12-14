# Relatório: exportação com charts recém-baixadas + songs.json acompanhado

**Data:** 12/12/2026. **Branch:** `feature/chart-sources`, ainda sem commit.

## Problema

1. O usuário cria uma campanha e baixa as músicas pelo app.
2. Ao exportar, aparece **"Exportação bloqueada"**, e cada música baixada mostra `(unresolved): Nenhum chart da biblioteca tem Artist/Title/Charter exatamente iguais.`
3. O bloqueio só some depois de reexportar o `songs.json` no YARG e carregá-lo de novo no app.

## Causa

A Revisão e a exportação analisavam a campanha com dados diferentes.

| Onde | Biblioteca | Evidências de Source |
|---|---|---|
| Revisão / diálogo de exportação (`viewModel.ts`, via `Studio.ctx()`) | songs.json **+ charts instaladas pelo app** (entradas provisórias) | referências + scan + instalações |
| `Studio.exportProject` | **só** o songs.json | só referências |

Por isso o diálogo dizia que dava para exportar, e a exportação real bloqueava.

## Correção

**Uma só análise** (`analyzePackage` em `packages/services/src/viewModel.ts`):
- é usada pela Revisão, pelo diálogo e pela exportação, com o mesmo contexto;
- o `.preset` continua sendo relido do ZIP gerado antes de gravar.

**Pendentes viram aviso** (`exportReadiness` + `isPendingResolution`):
- vale para a música encontrada **só** em charts instaladas pelo app, que o songs.json ainda não tem;
- ela gera o aviso "«X»: baixada pelo Career Studio e ainda não vista pelo YARG. Atualize as músicas no YARG antes de jogar.";
- a SongTuple dela vem do próprio `.sng`, pelas regras do YARG.Core (proveniência `local-scan`);
- os casos `unresolved` e `ambiguous` de verdade continuam bloqueando.

**songs.json acompanhado:**
- `LibraryStore` guarda `sourcePath`, `sourceMtimeMs` e `sourceSize` no `meta.json`. Uma meta antiga, sem esses campos, fica sem vínculo e nada quebra.
- `refreshFromSource()` devolve `unchanged | updated | missing | invalid | unlinked`:
  - **só lê** o arquivo do usuário;
  - valida o conteúdo antes de substituir a cópia;
  - um arquivo pela metade não apaga nada.
- `Studio.syncLibrary()` calcula a diferença (+/−) e escaneia as pastas de novo quando elas já tinham sido escaneadas. Ela roda também ao abrir o app.
- No processo principal, `apps/desktop/src/main/librarySync.ts`:
  - `fs.watch` na **pasta** do arquivo, filtrando pelo nome, com espera de 1,5 s;
  - checagem também quando a janela ganha foco, no máximo a cada 5 s;
  - uma checagem por vez;
  - quando há `updated`, avisa o renderer pelo canal `ycs:library`.
- **Interface:**
  - toast "Biblioteca atualizada automaticamente: +N / −M chart(s)";
  - a Revisão e a Carreira de jogo recarregam sozinhas, porque já dependiam da biblioteca;
  - a Biblioteca mostra "Acompanhando: <caminho>" com o botão **Parar de acompanhar**.

**Fato do YARG** (`Assets/Script/Song/Exporters/SongExport.cs`, commit `6eeb988a`): o Export Songs em JSON abre um diálogo de salvar (`FileExplorerHelper.OpenSaveFile(null, "songs", "json", …)`). **Não há pasta fixa.** Por isso o app acompanha o último arquivo importado, em vez de adivinhar um local.

## Testes

**Novos:**
- `services/src/sources/integration.test.ts`: depois de instalar uma chart (rede simulada), a exportação dá `ok` com o aviso, e a Revisão e a exportação concordam. Antes da correção, o teste reproduzia exatamente a mensagem do usuário.
- `core/src/sources/pending.test.ts`:
  - pendente → aviso, sem bloqueio;
  - chart presente no songs.json → sem aviso;
  - `unresolved` continua bloqueando.
- `services/src/librarySync.test.ts` (7 testes):
  - o vínculo é gravado no import;
  - arquivo regravado → `updated` com +1;
  - mesmo conteúdo → `unchanged`;
  - arquivo pela metade → `invalid`, sem perder a cópia;
  - arquivo apagado → `missing`;
  - o arquivo nunca é alterado;
  - a mudança feita com o app fechado é lida ao abrir;
  - parar de acompanhar mantém a biblioteca.

**Resultados:**

| Verificação | Resultado |
|---|---|
| `npx vitest run` | 33 arquivos / **482** testes (eram 472) |
| `YCS_NO_FIXTURES=1 npx vitest run` | 24 / **353** (eram 343) |
| `npm run typecheck` | 0 erros |
| `npm run app:build` | ok |

**Vigia real** (`tmp/watch-check.ts`, numa pasta temporária, com `fs.watch` de verdade):

| Situação | Resultado |
|---|---|
| Regravar o arquivo | 1 recarga (+1) |
| Gravar um temporário e renomear por cima | 1 recarga (+2) |
| Gravar pela metade e completar logo em seguida | 1 recarga, só no fim (+1) |
| Outro arquivo na mesma pasta | nada |

**Captura:** a Biblioteca com "Acompanhando…", com dados isolados (`tmp/appdata-sync`).

## Limitações

- **Teste humano (13/12/2026):** o usuário criou 3 campanhas e as 3 funcionaram no YARG. Não foi registrado quais recursos cada campanha usou.
- Não foi conferido se o diálogo de salvar do YARG volta à última pasta usada.
- **Bibliotecas importadas antes desta versão não têm vínculo.** É preciso usar "Atualizar songs.json" **uma vez**; dali em diante, salvar por cima basta.
- **Sem o songs.json novo, o app não sabe se o YARG já atualizou as músicas.** Por isso o aviso continua até ele chegar.
- **Ler o `songcache.bin` do YARG** dispensaria o Export Songs, mas é um formato binário interno e versionado do YARG.Core. Não foi feito sem verificar o formato no código.
- **Pastas de rede ou sincronizadas** podem não emitir eventos. Nesse caso vale a checagem ao focar a janela.
- **Música copiada à mão para a pasta** (sem passar pelo app) continua precisando do songs.json novo para deixar de bloquear. A releitura automática cuida disso quando o arquivo é salvo por cima.

## Arquivos

- **core:**
  - `sources/pending.ts` (`isPendingResolution`);
  - `career/readiness.ts`;
  - `sources/pending.test.ts`.
- **services:**
  - `viewModel.ts` (`analyzePackage`, `PENDING_REASON`, campos do `LibraryDTO`);
  - `studio.ts` (`exportProject`, `syncLibrary`, `unlinkLibrarySource`, sincronização ao abrir);
  - `libraryStores.ts` (vínculo e `refreshFromSource`);
  - `api.ts` (`LibrarySyncResult`, `LibraryDTO.sourcePath/autoSync`);
  - `librarySync.test.ts`;
  - `sources/integration.test.ts`.
- **desktop:**
  - `main/librarySync.ts` (novo);
  - `main/index.ts`;
  - `shared/ipc.ts` (`library.unlinkSource`, `library.onChanged`, `LIBRARY_CHANNEL`);
  - `preload/index.ts`;
  - `renderer/App.tsx`;
  - `renderer/screens/Library.tsx`;
  - `styles.css`.
- **docs:**
  - `CHART-SOURCES.md`;
  - `README.md` e `README.en.md`;
  - `CHANGELOG.md`;
  - este relatório.

## Como reproduzir

```sh
npx vitest run packages/services/src/sources/integration.test.ts packages/services/src/librarySync.test.ts packages/core/src/sources/pending.test.ts
npx tsx tmp/watch-check.ts   # vigia real numa pasta temporária (script local, fora do Git)
```

**No app:**
1. Biblioteca → **Atualizar songs.json** e escolha o arquivo.
2. No YARG, faça o Export Songs salvando por cima desse arquivo.
3. Volte ao app: o toast aparece e a contagem muda, sem clicar em nada.
