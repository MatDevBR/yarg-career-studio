# Arquitetura — YARG Career Studio

## Decisões

| Decisão | Escolha | Por quê |
|---|---|---|
| Casca desktop | **Electron + React + TypeScript** (etapa seguinte) | Node 24 já instalado; sem Rust/MSVC (exigidos pelo Tauri 2). Acesso a arquivos, processos e SQLite somente leitura (`node:sqlite`) pelo processo main; empacotamento portátil. Custo: instalador maior (~90 MB). Decisão do usuário em 11/12/2026. |
| Núcleo | TypeScript puro em `@ycs/core`, **sem dependências de terceiros em runtime** (só `node:zlib` e `node:crypto`) | Testável em Node/Vitest; roda no processo main do Electron. O renderer fica isolado (sandbox) e fala com o main por IPC. |
| ZIP | Leitor e gravador próprios, mínimos | Controle total das validações (travessia, duplicatas, CRC, bombas, ZIP64, criptografia) e cópia de entradas sem recompressão. |
| Persistência de projetos | JSON (Fase 2), SQLite só se for preciso | Simplicidade; sem servidor. |
| Testes | Vitest com as fixtures reais | O critério de aceitação é o round-trip byte a byte e as regressões reais. |

## Pacotes

```
packages/core   @ycs/core — domínio, sem acesso a disco
  json/       parse com BigInt sem perda; serialização Newtonsoft Indented; EOL e BOM preservados
  zip/        leitor e gravador ZIP defensivos
  compat/     perfil da build (enums, ordem de campos, campos ainda não validados)
  preset/     documento que preserva o original, pacote .preset, validação, diff, IDs, nome de instalação, mídia
  library/    importação do songs.json, normalização (só para busca), chartsAvailable, candidatos
  resolver/   referências confirmadas e sua origem, estados de resolução, propostas de correção
  career/     operações de edição que preservam IDs, progressão, prontidão para exportar
packages/host   @ycs/host — sistema de arquivos: gravação atômica, proteção das pastas do YARG, detecção (só leitura) de carreira instalada
packages/services @ycs/services — estado da aplicação: projetos, biblioteca, referências, mapeamentos, histórico, view models (Node puro, testado)
packages/cli    ycs — inspect | resolve | library | diff | export
apps/desktop    Electron + Vite + React: main (Studio + IPC fechado + ycs-media://), preload tipado, renderer sem Node
```

Detalhes da interface: [REPORT-UI.md](REPORT-UI.md).

## Princípios aplicados no código

1. **O original manda.** `CareerPresetDoc.raw` é a árvore JSON original. Sem edição, `serializeDoc` devolve os bytes originais. Com edição, só os campos tocados mudam; campos desconhecidos e a ordem das chaves continuam.
2. **IDs são intocáveis em edições.** Novas entradas recebem o Id que o editor do YARG geraria (MD5 → System.Guid) e um GUID aleatório se houver colisão. `duplicateAsNewCampaign` é a única operação que troca IDs, e de propósito.
3. **Identificar não é sugerir.** O `resolver` só marca `resolved` quando há evidência (referência confirmada ou mapeamento salvo). Fuzzy serve apenas para ordenar candidatos. Source nunca é deduzida de Playlist, charter ou conID.
4. **Validar sem corrigir.** Enum desconhecido é erro, não é "consertado". Campos sem efeito comprovado geram aviso.
5. **Nada é escrito no YARG nesta fase.** `@ycs/host` recusa destinos em `%USERPROFILE%\AppData\LocalLow\YARC` e `%LOCALAPPDATA%\YARC`.

## Estados de resolução

| Estado | Significado | Exportação |
|---|---|---|
| `resolved` | Identidade confirmada por referência (preset do editor ou validado no jogo) ou por mapeamento salvo | ok |
| `manual-unverified` | Chart encontrado, mas a Source/ShortName não pode ser verificada pelo songs.json | aviso |
| `ambiguous` | Vários charts com o mesmo Artist/Title/Charter, Sources divergentes ou ShortName ligado só pelo título | bloqueia (ou rascunho explícito) |
| `unresolved` | Não está na biblioteca, tupla incompleta ou hash zero | bloqueia (ou rascunho explícito) |

## Próximas etapas

1. ~~UI manual mínima (Electron)~~ — feita, ver [REPORT-UI.md](REPORT-UI.md).
2. **Fase 2:** estante, projetos persistentes, detecção da instalação (somente leitura), botão Jogar com instruções de navegação, CLI `play --campaign <id>` do próprio Career Studio.
3. **Fase 2/3:** instalação direta em `custom/careers` (YARG fechado, preview, backup, rollback), highway por campanha aplicada e restaurada campo a campo, abertura direta só por mecanismo real.
