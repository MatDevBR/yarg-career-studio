# Relatório: Modo IA assistida

Desenvolvido na branch `feature/ai-integration` a partir de `v0.1.0-alpha` e publicado em `v0.2.0-alpha`. Data: 2026-12-12.

## O que foi feito

| Área | Entrega |
|---|---|
| Contratos | `docs/AI-PROVIDERS.md`: parâmetros conferidos nos `.d.ts` dos SDKs oficiais instalados: `@anthropic-ai/sdk` 1.20.0, `openai` 7.73.0 e `@google/genai` 3.9.0. |
| Núcleo puro (`packages/core/src/ai`) | Dossiê de banda (tipos, JSON Schema, saneamento, lacunas), seleção de charts do artista (colaborações, versões duplicadas e escolha da melhor), plano de campanha (schema, normalização, validador e construção do preset usando as operações existentes), prompts versionados e estimativa de custo. |
| Serviços (`packages/services/src/ai`) | `AiService`: chaves, configurações, dossiês com histórico, rascunhos, plano, criação do projeto, arte, jobs canceláveis, limite de custo e histórico de uso. Adaptadores de texto (Anthropic, OpenAI, Gemini) e de imagem (OpenAI, Gemini), mais provedores falsos para testes e capturas. |
| Desktop | Chaves guardadas com `safeStorage` (DPAPI) em `secrets.bin`. Métodos IPC `ai.*` na lista fechada e canal de progresso só de saída. Telas: Configurações de IA, Contextos de banda, assistente Criar com IA (6 passos) e Arte com IA na Visão geral. |

### Regras garantidas pelo código, não pelo prompt
- **Músicas:** a IA só pode usar as referências `s1…sN` das charts que você selecionou. Referência inventada ou repetida e capítulo vazio são erros, e o rascunho não vira projeto. A identidade de cada música (SongTuple) é resolvida de novo pelo app no momento de criar.
- **Números e enums:** requisitos de desbloqueio vêm de `suggestUnlockCriteria` com a dificuldade que você escolhe. Palco é restrito ao enum da b4472. IDs são sempre novos.
- **Campos não verificados:** a IA não preenche `BackgroundImage`, `MediaFilename` nem `VenueHint`.
- **Fontes:** URLs vêm só dos metadados do provedor (blocos de resultado da busca, anotações `url_citation` e `groundingMetadata`). O modelo cita apenas `S1…Sn`, e ids desconhecidos são descartados.
- **Dados enviados:** nome do artista, título, álbum, ano, gênero e duração. Nada de caminho, charter, Source ou perfil. A prévia mostra exatamente isso antes de cada chamada.
- **Chaves:** nunca saem do processo principal, nunca entram em settings, histórico, rascunhos, view models ou exportações (há um teste que procura a chave nos arquivos gerados). Mensagens de erro são filtradas.
- **Custo:** a estimativa aparece antes de cada execução. Preço desconhecido é mostrado como "desconhecido", nunca inventado. Passar do limite por execução exige confirmação explícita.

## Modo copiar e colar (sem API)
Pedido do usuário: usar a IA sem pagar API. O app monta o prompt e o usuário leva a um chatbot qualquer (ChatGPT, Gemini, Claude…) e cola a resposta de volta.
- **Dois prompts:**
  - Contexto da banda: um único texto que junta pesquisa e estruturação, nas profundidades Rápido, Inteligente e Aprofundado, e é salvo para reaproveitar.
  - Campanha: as mesmas regras do modo API, com as refs `s1…sN`.
- **Arte:** cada proposta tem "Copiar para gerar no chatbot" (com as restrições fixas). A imagem gerada entra por "Usar imagem própria".
- **Leitura da resposta colada** (`packages/core/src/ai/chat.ts`):
  - Só JSON, limite de 500 mil caracteres, nada é executado.
  - Tolera bloco ```json, texto em volta, aspas tipográficas e vírgula sobrando.
  - Respostas cortadas ou sem JSON viram mensagens com a dica do que pedir ao chatbot.
  - Depois passa pelos mesmos saneadores e validadores do modo API: músicas inventadas bloqueiam a criação, e identidades, IDs e requisitos continuam calculados pelo app.
- **Fontes:** aqui não há metadados de busca. Os links são os que o chatbot escreveu, só http(s), e ficam marcados como **não conferidos** no dossiê (`meta.sourcesUnverified`).
- **Sem chave nem rede:** nenhum método desse modo usa chave ou provedor. O teste usa uma fábrica de provedores que falha se for chamada.
- **Modo captura:** nunca lê o `secrets.bin` real. Ganhou o passo `fill:seletor@arquivo` para simular a colagem.

## Arte no estilo de capa (Rock Band / Guitar Hero)

Pedido depois do primeiro teste: a arte saía genérica. Agora todo prompt de arte (gerado pela API ou copiado para o chatbot) é montado pelo app a partir da campanha (`packages/core/src/ai/art.ts`):
- **Foco:** se um artista tem 70% ou mais das músicas (grafias diferentes contam juntas), a capa é tratada como a "edição oficial da banda", com as eras do dossiê (clima, cores, símbolos) ou os nomes dos capítulos. Abaixo disso, é um "jogo hipotético" com o tema do título, da descrição, dos capítulos e dos gêneros, e qualquer banda mostrada é fictícia.
- **Estilo:** capas e key art de Guitar Hero e Rock Band dos anos 2000–2010 (edições de banda, ou os jogos principais no caso misto).
- **Regras fixas:** integrantes reais só como figuras ilustradas, sem rosto fiel; sem logos oficiais do Rock Band, do Guitar Hero ou da banda; sem copiar capas de álbum ou de jogo; 16:9 com o topo escuro para o texto do YARG.
- **Título na arte:** caixa "Incluir o título na arte", desmarcada por padrão (o YARG já escreve o título por cima, e geradores erram letras). Marcada, pede o título uma vez, como logo no terço inferior.
- **Conceitos iniciais:** 3 por foco (banda: Capa da banda, Eras, Turnê final; mista: Capa do jogo, Tema do título, Palco lendário). Aparecem na Visão geral e completam as propostas que a IA não escreveu. O prompt da campanha (`PROMPT_VERSION` 2026-12-12.2) também pede os 3 conceitos nesse estilo.
- **Limite real:** o resultado depende do gerador de imagem. Não testei com o ChatGPT; falta o teste humano.

## Testes

```
npm test            167 passaram (antes: 111)
                    packages/core/src/ai/ai.test.ts        17
                    packages/core/src/ai/chat.test.ts       8
                    packages/services/src/ai/ai.test.ts    20
                    packages/services/src/ai/chat.test.ts   4
npm run typecheck   ok
npm run app:build   ok (os SDKs ficam externos ao bundle do main e fora do renderer)
```

O que os testes cobrem, sem rede:
- **Seleção:** Linkin Park da biblioteca real (41 charts, 2 duplicatas: Blackout e Heavy Is the Crown). Twenty One Pilots com 39 identificadas.
- **Plano e preset:** validação de plano (ref inventada, duplicada, capítulo vazio, palco inválido, músicas deixadas de fora). Construção do preset com requisitos [0, 18, 130], IDs únicos e identidades iguais às do resolver. Round-trip do `.preset`.
- **Contexto da banda:** os 3 modos de dossiê. O Rápido não pesquisa. O Inteligente pesquisa só as lacunas e só com permissão. Provedor sem busca web cai para o conhecimento do modelo, com aviso. O Aprofundado pesquisa e depois estrutura. Antes de atualizar, guarda backup no histórico.
- **Proteções:** limite de custo e confirmação, cancelamento, chave ausente, chave nunca gravada em arquivo.
- **Arte:** 3 opções; escolher uma define o fundo; a exportação leva só `background.png`; nomes com travessia de diretório são recusados.
- **Extratores de fontes** dos 3 provedores, com respostas no formato documentado.

Verificação visual: com `YCS_AI_FAKE=1` (aceito **só** junto com `YCS_CAPTURE_DIR`), capturei Configurações, Contextos, os 6 passos do assistente e a escolha de arte na Visão geral.

## Limitações reais
- **Provedores reais não foram chamados.** Os adaptadores seguem os tipos dos SDKs, mas o comportamento real depende do seu teste com suas chaves: qualidade do texto, busca web, recusas, formatos e preços.
- **OpenAI e Gemini:** os nomes de modelo não vêm pré-preenchidos. Use "Listar" (lista os modelos da sua conta) ou digite o nome. Só a Anthropic tem modelo padrão (`claude-opus-5-5`) e preços embutidos. Para os outros, o custo aparece como "desconhecido" até você informar o preço nas Configurações.
- **Estimativa de tokens:** é aproximada (caracteres ÷ 4). O custo real fica no histórico de uso quando o provedor informa.
- **Prompts de arte:** os do plano só existem no assistente. Na Visão geral o app sugere 3 prompts genéricos editáveis.
- **Imagem:** a arte gerada é 16:9, e a referência do menu de carreira do YARG é 1600×1440. O YARG recorta a imagem; confira no jogo.
- **Testes humanos:** não declaro compatibilidade no jogo nem qualidade das campanhas geradas sem o seu teste.

## Como reproduzir (sem API)
1. Em **Criar com IA**, escolha Linkin Park e revise as músicas.
2. No passo **Contexto**, deixe "Chatbot (copiar e colar)". Clique em **Copiar prompt**, cole numa conversa nova do ChatGPT, copie a resposta inteira e cole no campo 2. Clique em **Salvar contexto**.
3. Em **Opções**, faça o mesmo com o prompt da campanha e clique em **Revisar campanha**. Edite o que quiser e clique em **Criar campanha**.
4. Em **Arte**, copie uma proposta, gere a imagem no chatbot, salve o arquivo e escolha-o em **Usar imagem própria**.
5. Exporte, importe no YARG e jogue o capítulo 1.

## Como reproduzir (com API)
1. `npm install`, depois `Abrir Career Studio.cmd` (ou `npm run app`).
2. Abra **Configurações** e cole a chave de um provedor de texto. Clique em **Testar**. Para gerar imagens, adicione também uma chave OpenAI ou Gemini e escolha o modelo de imagem com **Listar**.
3. Em **Contextos de banda**, crie o de Linkin Park no modo **Rápido**. Depois, se quiser, autorize a pesquisa web e use o **Inteligente**. Revise o que estiver marcado como incerto.
4. Abra **Criar com IA**, escolha Linkin Park, revise as músicas, use o contexto salvo, escolha as opções e clique em **Gerar campanha**. Revise e edite, depois **Criar campanha**.
5. Gere as **3 artes** e escolha uma. Abra no editor, confira a Revisão e exporte o `.preset`.
6. No YARG: Settings › Presets › Career Presets › Import. Jogue o capítulo 1 e confira se o capítulo 2 libera pelos requisitos.

Capturas sem chave, com provedores falsos:
```
cd apps/desktop
set YCS_DATA_DIR=<pasta de teste>
set YCS_CAPTURE_DIR=<saída>
set YCS_AI_FAKE=1
set YCS_CAPTURE_ROUTES=/settings;;/contexts;;/ai/new|text:Linkin Park>>text:Continuar
npx electron .
```
Passos de captura, separados por `>>`: `seletor` clica, `text:Rótulo` clica num botão ou link com esse texto, e `scroll:seletor` rola até o elemento.

## Arquivos
- **Novos:**
  - `docs/AI-PROVIDERS.md`, `docs/REPORT-IA.md`
  - `packages/core/src/ai/`: `dossier.ts`, `select.ts`, `plan.ts`, `prompts.ts`, `cost.ts`, `chat.ts`, `index.ts`, `ai.test.ts`, `chat.test.ts`
  - `packages/services/src/ai/chat.test.ts`, `apps/desktop/src/renderer/src/components/ChatRoundTrip.tsx`
  - `packages/services/src/ai/`: `aiApi.ts`, `aiService.ts`, `secrets.ts`, `ai.test.ts`
  - `packages/services/src/ai/providers/`: `types.ts`, `anthropic.ts`, `openai.ts`, `gemini.ts`, `fake.ts`, `index.ts`
  - `apps/desktop/src/main/secrets.ts`
  - `apps/desktop/src/renderer/src/components/`: `ai.tsx`, `ArtPicker.tsx`, `DossierEditor.tsx`
  - `apps/desktop/src/renderer/src/screens/`: `AiSettings.tsx`, `Contexts.tsx`, `AiWizard.tsx`
- **Alterados:**
  - Raiz: `README.md`, `package-lock.json`
  - Núcleo: `packages/core/src/index.ts`
  - Serviços: `packages/services/package.json` e, em `packages/services/src/`, `api.ts` (origem `ai`), `index.ts`, `projectStore.ts` (`createFromDoc`, leitura recursiva de mídia com caminho absoluto) e `studio.ts` (serviço de IA e `setBackgroundBytes`)
  - Desktop: `apps/desktop/package.json`
    - `src/main/index.ts`: handlers `ai.*`, modo captura com vários passos, provedores falsos só em captura
    - `src/preload/index.ts`
    - `src/shared/ipc.ts`
    - Em `src/renderer/src/`:
      - `App.tsx`: rotas e menu
      - `components/Icon.tsx`
      - `screens/Shelf.tsx`: botão "Criar com IA"
      - `screens/Editor.tsx`
      - `screens/editor/Overview.tsx`: Arte com IA
      - `styles.css`
