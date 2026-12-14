# Relatório — UI manual mínima (passo 3)

**Data:** 11/12/2026 · **Estado:** app desktop funcional em modo manual/offline. Verificado com testes automatizados e capturas da janela real do Electron. Ainda sem teste de uso feito por uma pessoa.

## Como rodar

```powershell
npm install
npm run app            # modo desenvolvimento (recarrega ao editar)
npm run app:build      # compila em apps/desktop/out
npx electron apps/desktop   # roda a versão compilada
npm test               # 92 testes
npm run typecheck      # núcleo, serviços e desktop
```

Os dados do app ficam em `%APPDATA%\YARG Career Studio\studio` (projetos, cópia do songs.json, referências, mapeamentos). Para usar outra pasta, defina `YCS_DATA_DIR`.

## O que existe

| Tela | Funções |
|---|---|
| **Estante** | Destaque da última campanha editada (arte, capítulos, músicas, estrelas, status), cards com capa, criar jogo, importar `.preset`/`.json`, exportar, duplicar com IDs novos, remover projeto (com confirmação; não toca no YARG). Aviso "mesmo Id" quando dois projetos são versões da mesma campanha. O botão **Jogar** está desativado e identificado como próxima etapa. |
| **Biblioteca** | Importa o songs.json, mostra estatísticas, gerencia campanhas de referência (confirmadas no jogo) e as Sources já vistas, e lista charts com busca, filtros (identificados, sem Source, bateria), instrumentos e estado de identificação. |
| **Editor › Visão geral** | Name, Title, Description e Source do preset. Prévia aproximada do menu de carreira com o fundo. Mostra o Id, o nome do arquivo instalado e a origem. |
| **Editor › Setlist** | Biblioteca ↔ capítulos. Adiciona com + ou arrastando. Reordena e move músicas entre capítulos sem trocar o Id. Cria, move e exclui capítulos (exclusão com confirmação). Edita o capítulo inteiro (textos, desbloqueio, palco, modo, recompensa, bônus; campos sem efeito comprovado vêm com aviso). |
| **Editor › Progressão** | Totais, linha da jornada, tabela editável de requisitos com "disponível ao liberar" e exigência em %. Sugere requisitos para médias de 3, 3,5, 4 ou 4,5★ por música anterior; só aplica com confirmação. |
| **Editor › Revisão** | Prontidão para exportar, correções de Source propostas pelas referências (com seleção), músicas pendentes ou não verificadas com o botão Corrigir, validação com ação direta para fundo ausente, e todas as mudanças desde o original. |
| **Exportar** | Checa prontidão, permite rascunho explícito quando só há pendências e avisa (só lendo `custom/careers`) se o mesmo Id já está instalado no YARG, situação em que o Import do jogo recusa. Depois mostra as instruções de importação e o botão "Mostrar na pasta". |
| **Identificar música** | Usa a identidade confirmada, a opção de referência (ex.: ShortName ligado só pelo título), a Source digitada (fica "não verificada" e é lembrada para aquele chart) ou um ShortName. Artist/Title/Charter vêm exatamente do songs.json. A Source nunca é escolhida automaticamente. |

Também há desfazer/refazer (botões e Ctrl+Z / Ctrl+Y), salvamento automático a cada ação e avisos de erro em toasts.

## Arquitetura desta etapa

- **`@ycs/services`** (Node puro, testado sem Electron): `Studio` é o dono do estado. Projetos ficam em pastas (`project.json`, `preset.json` com os bytes preservados, `original.json` para o diff, `media/`). Inclui biblioteca, referências (deduplicadas por SHA-256), mapeamentos manuais, sessão com histórico e view models.
- **`apps/desktop`**: o main tem o `Studio`, diálogos nativos e o protocolo `ycs-media://` restrito à pasta de mídia de cada projeto. O IPC usa uma lista fechada de métodos e verifica a origem de quem chama. O preload expõe `window.ycs` tipado; o renderer roda em sandbox, com `contextIsolation` e CSP, sem Node. Navegação externa e `window.open` são bloqueados.
- O renderer só manda **comandos** (`EditorCommand`) e recebe **view models**. Validação, resolução e IDs ficam no main.
- Ao importar um `.json` no layout instalado (`<nome>.<id8>.json` + pasta homônima), as mídias referenciadas são lidas da pasta irmã, só em leitura.

## Testes adicionados

- **`studio.test.ts` (10 testes):** biblioteca e referências, importação com IDs e mídia preservados, desfazer/refazer e reabertura do disco, música manual "não verificada" com mapeamento lembrado, bloqueio e rascunho, exportação válida que recusa sobrescrever, correções de Source, duplicar e excluir, mídia da pasta irmã, fundo PNG aceito e não-imagem recusado.
- **`host.test.ts`:** detecção de carreira instalada (sufixo + Id confirmado lendo o arquivo).
- **`core`:** sugestão de requisitos e Sources conhecidas.
- **Verificação visual:** capturas da janela real em modo compilado e em desenvolvimento (`YCS_CAPTURE_DIR`/`YCS_CAPTURE_ROUTES`) da estante, biblioteca, visão geral, setlist, capítulo, progressão, exportação (com o aviso de Id instalado vindo da instalação real) e revisão aplicando as 12 correções.

## Limitações reais

- Arrastar e soltar não foi testado automaticamente, só a lógica de mover por comando. Falta o uso real.
- A escolha de um fundo novo não entra no desfazer (o arquivo é substituído no projeto).
- Sem i18n: textos em português no código.
- Sem instalador/portátil (`electron-builder`): roda via npm/electron.
- Jogar, detecção da instalação, abertura direta e Steam ficam para as próximas etapas (passo 4 em diante).
- O renderer em produção não é minificado (padrão do electron-vite). Não afeta o uso local.

## Arquivos principais

`packages/services/src/{api,studio,projectStore,libraryStores,viewModel,store}.ts`, `packages/host/src/index.ts` (+`findInstalledCareers`), `packages/core/src/career/progression.ts` (+`suggestUnlockCriteria`), `packages/core/src/resolver/resolver.ts` (+`knownSources`), `packages/core/src/preset/package.ts` (+`packageFromParts`), `apps/desktop/**` (main, preload, shared/ipc, renderer: `App`, `screens/{Shelf,Library,Editor}`, `screens/editor/{Overview,Setlist,Progression,Review}`, `components/{IdentifyDialog,ExportDialog,ui,Icon}`, `styles.css`).

## Atualização — identificação automática pelas pastas de músicas

- **Scanner somente leitura** (`@ycs/core` scan/*: song.ini, .chart, songs.dta, STFS/CON, .sng, rich text; `@ycs/host` scan.ts). Segue as regras do YARG.Core (DISCOVERY §10).
- **Pastas**: lidas do `settings.json` do YARG (SongFolders) ou escolhidas pelo usuário.
- **Quando roda**: ao abrir o app (se a biblioteca já existe e nunca foi escaneada), ao importar o songs.json pela primeira vez e pelo botão **Escanear** (Biblioteca e Setlist).
- **Resultado real**: 629/641 charts identificados, 0,6 s; concordância com as Sources confirmadas no jogo exibida na Biblioteca (37/39).
- **Divergências** aparecem na Biblioteca e na Revisão (seção "Divergências de Source"). As propostas de correção usam a evidência mais forte.
- **Testes**: +19 (`scan.test.ts` com STFS/.sng sintéticos, regras de ini/dta/cores e hierarquia; `studio.test.ts` com scan de pasta sintética). Os testes dos serviços ficam isolados das pastas reais (`yargEnv`). Total: 111.
- **Limitações**: o scan roda no processo principal (trava a janela por ~1 s nesta biblioteca); pacotes `songs_updates`/`songs_upgrades` e UltraStar não são lidos; as 2 divergências do piloto pedem conferência no jogo.
