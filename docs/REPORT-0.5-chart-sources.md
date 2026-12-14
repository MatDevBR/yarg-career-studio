# Relatório 0.5.0-alpha.1: busca e instalação de charts (Fontes de charts)

Branch `feature/chart-sources`, etapas 0 a 8. Como o recurso funciona para quem usa o app está em
[CHART-SOURCES.md](CHART-SOURCES.md).

## O que foi feito

As Carreiras de jogos e o editor já mostravam quais músicas faltavam. Agora dá para **procurar e
instalar** as que faltam, uma por uma ou em lote, sem sair do app. O caminho é:

busca no Chorus Encore → ranking com motivos → revisão do usuário → fila de downloads → `.sng` validado
na pasta de músicas → recálculo da biblioteca.

O recurso vem **desligado**. Sem ativá-lo, nada usa a rede e o resto do app não muda.

| Etapa | Commit | Arquivos principais | Papel |
|---|---|---|---|
| 0. Spike | (scratchpad) | — | Confirmou que o `md5` da API não é o MD5 do arquivo, o layout do `.sng` (`SngFile.cs`), o mapeamento `drumType` 0/1/2 e o User-Agent honesto aceito pelo Encore. Gravou fixtures só com metadados. |
| 1. Núcleo | `f52e285` | `packages/core/src/sources/{types,encore,rank,owned,want}.ts` | Mapeia a resposta v1, remove duplicatas por `chartId`, filtra por instrumento, pontua título, artista, versão e origem, calcula a confiança e marca "já tenho" / "outra versão". |
| 2. Provedor | `c3b9676` | `packages/services/src/sources/{encoreProvider,rateGate,searchCache,provider}.ts` | API v1 com `source:"api"`. No máximo 1 busca por vez e 40 a cada 30 s. Respeita o backoff em 503 e pausa em 429; não repete 504 nem 4xx. Cache de 24 h. |
| 3. Instalação | `df93c70` | `installer.ts`, `downloadQueue.ts`, `core/sources/{install,sngCheck}.ts` | Lista fixa de hosts, limite de tamanho, `.partial` no mesmo volume, validação do `.sng`, nunca sobrescreve, manifesto com sha256 e desfazer conferido, cancelamento sem sobras. |
| 4. Biblioteca | `a736fdf` | `core/sources/pending.ts`, `sourcesService.ts`, `studio.ts` | A chart instalada vira entrada provisória ("instalada, aguardando o YARG") com a SongTuple lida do próprio `.sng`, até o próximo `songs.json`. |
| 5. Busca individual | `d2d384d` | `ChartFinder.tsx`, `ChartSourcesSettings.tsx`, IPC `sources.*` | Botão Buscar nas Carreiras de jogos e na Revisão, configurações com aviso de direitos e modo de captura `YCS_SOURCES_FAKE=1`. |
| 6. Lote e fila | `c7535b9` | `BatchFinder.tsx`, `Downloads.tsx`, `batch.ts` | "Completar campanha" busca todas as ausentes e só pré-marca as de confiança alta. Painel de downloads com cancelar, tentar de novo e desfazer. |
| 7. Compartilhamento | `33aa1a3` | `core/sources/share.ts`, `studio.ts`, `ExportDialog.tsx`, `Review.tsx` | Arquivo `.chart-sources.json` ao lado do `.preset`. Busca da mesma chart por hash ao receber. Atalho "Baixar as N que faltam…" com a busca desligada. Subpasta por jogo ou campanha. |
| 8. Documentação | este commit | `docs/CHART-SOURCES.md`, este relatório, READMEs, CHANGELOG | README reescrito, capturas novas e versão 0.5.0-alpha.1. |

## Decisões

- **API oficial do Encore em vez de copiar outro app.** O Chart Manager (MIT) usa endpoints sem
  versão, User-Agent falso de navegador e raspagem de Google Drive/Mediafire para o RhythmVerse. O
  Bridge (cliente oficial do Encore) é GPL-3. A implementação aqui é própria e segue só a documentação
  pública do Encore. Nenhum código foi copiado.
- **RhythmVerse só como link.** O site não tem API pública e o `robots.txt` bloqueia acesso
  automatizado. Fica o botão que abre o site e copia "Artista - Título".
- **Charts extraídas de jogos (decisão do usuário):** a origem aparece sempre. A preferência vem
  desligada e só sobe essas versões na lista. O aviso diz que a autorização dessas cópias não pode
  ser confirmada.
- **`.sng` instalado como está.** O YARG lê `.sng` nativamente. Por isso não há extração de
  zip/rar/7z nem conversão de CON, nem binários externos ou dependências novas.
- **Dicas fora do `.preset`.** O YARG lê todos os `.json` de `custom/careers`. Por isso as dicas vão
  num arquivo separado, ao lado do `.preset`, e nunca dentro dele. Só entram charts instaladas pelo
  app, porque o `md5` do Encore não pode ser obtido a partir de um arquivo instalado à mão.
- **Pasta por campanha (pedido do usuário).** Ligada por padrão. O nome vem do título do jogo no
  catálogo ou do nome da campanha. É calculado no processo principal, nunca enviado pela interface,
  e é saneado para Windows: sem `..`, sem barras e sem nomes reservados.

## Testes

```text
npx vitest run                    32 arquivos, 463 testes, todos passam
YCS_NO_FIXTURES=1 npx vitest run  23 arquivos, 334 testes, todos passam
npm run typecheck                 0 erros
npm run catalog:check             21/21 templates válidos
npm run app:build                 ok
```

Os testes da busca de charts são 110, em 10 arquivos (`packages/core/src/sources`,
`packages/services/src/sources` e `apps/desktop/src/renderer/src/components/batch.test.ts`). Nenhum
deles usa rede: o `fetch` é falso e as pastas são temporárias. Eles cobrem:
- o corpo exato das requisições e os limites;
- 429, 503 e 504;
- downloads truncados, grandes demais, cancelados e parados;
- o desfazer conferido por hash;
- o lote;
- o compartilhamento completo, de quem exporta a quem recebe;
- a pasta por campanha, inclusive nomes perigosos.

**Verificação visual:** capturas da janela real com dados isolados (`YCS_DATA_DIR`) e o Encore
simulado (`YCS_SOURCES_FAKE=1`, aceito só em modo de captura e nunca no app empacotado).

**Rede real:** apenas no spike da etapa 0, com uma busca e um download do Encore para uma pasta
temporária fora da biblioteca.

## Limitações reais

- **Teste humano (13/12/2026):** o usuário criou 3 campanhas e as 3 funcionaram no YARG. Não foi registrado quais recursos cada campanha usou.
- O nome exato da opção de atualizar músicas no YARG b4472 não foi confirmado.
- A busca por hash das campanhas compartilhadas foi testada só com o Encore simulado.
- A fila de downloads fica só na memória: fechar o app cancela o que estava em andamento.
- Charts instaladas antes desta versão não têm `chartHash`. As dicas delas usam só o `md5`.
- O desfazer apaga o arquivo, mas a pasta da campanha continua lá mesmo que fique vazia. Charts
  instaladas antes da pasta por campanha continuam na pasta de destino.
- O RhythmVerse abre sem o termo de busca preenchido: não foi encontrado um parâmetro de URL para
  isso.

## Como reproduzir

```cmd
npm test
npm run typecheck
npm run app            :: Configurações › Fontes de charts › ativar; Carreiras de jogos › um jogo › Buscar
```

Para capturas sem rede e sem tocar nos seus dados, rode `npm run app:build` e depois `npx electron .`
em `apps\desktop`, com estas variáveis:

- `YCS_DATA_DIR=<pasta de teste>`
- `YCS_SOURCES_FAKE=1`
- `YCS_CAPTURE_DIR=<saída>`
- `YCS_CAPTURE_ROUTES=/games/green-day-rock-band|.bf-open>>wait:9000`
