# Relatório v0.3.0-alpha: instalador e idiomas (PT-BR / English)

## Etapa A: instalador e executável

### O que foi feito
- **Empacotador:** electron-builder 26 (devDependency) gera duas saídas para Windows x64:
  - **NSIS:** instalação por usuário, sem admin, com escolha de pasta, atalhos no Menu Iniciar e na Área de Trabalho e licença MIT na tela. `deleteAppDataOnUninstall: false`.
  - **Portátil:** um único .exe.
  - A configuração fica em `apps/desktop/electron-builder.yml`.
- **Bundle autocontido:**
  - O main embute as dependências (`externalizeDeps: false`). Todas as dependências do desktop viraram devDependencies.
  - O pacote final contém só `out/**` e `package.json`, em asar, sem `node_modules`. Isso evita os problemas de hoisting dos workspaces do npm.
  - Conferido: `out/main` só faz `require` de builtins do Node e do `electron`.
- **Ícone:**
  - Gerado por código em `apps/desktop/scripts/make-icon.mjs`, sem arte de terceiros. O resultado é `apps/desktop/build/icon.png`, de 512 px.
  - No modo dev, a janela usa o mesmo ícone.
- **Main:**
  - Instância única: abrir de novo foca a janela existente. Isso evita dois processos gravando o mesmo store.
  - `YCS_AI_FAKE` é ignorado no app empacotado.
- **Dados:** o app empacotado usa a mesma pasta de dados, `%APPDATA%\YARG Career Studio`, que o modo dev. Projetos, biblioteca, contextos e chaves (DPAPI, mesmo usuário do Windows) aparecem como estão.
- **Versão:** 0.3.0 em todos os workspaces.

### Verificação
- `npm run app:dist` gera os arquivos abaixo. O primeiro build baixou o Electron e o NSIS.

  | Arquivo | Tamanho |
  |---|---|
  | `YARG-Career-Studio-Setup-0.3.0.exe` | ~117 MB |
  | `YARG-Career-Studio-0.3.0-portable.exe` | ~106 MB |
  | `win-unpacked\` | pasta, não medida |

- Metadados do .exe: ProductName "YARG Career Studio", versão 0.3.0 e copyright conferidos. O ícone extraído do .exe mostra o disco.
- `win-unpacked\YARG Career Studio.exe` rodou em modo captura, com uma cópia de dados em `tmp/`. Saiu com código 0, e a estante, a biblioteca, o editor (com arte via protocolo de mídia) e o assistente de IA renderizaram, também em inglês.
- **O instalador não foi executado nesta máquina**, porque ele cria atalhos e registro de desinstalação. Isso fica para o teste humano abaixo.

### Limitações reais
- Sem assinatura de código: o SmartScreen avisa "editor desconhecido". Para seguir, é **Mais informações › Executar assim mesmo**.
- Sem atualização automática: para atualizar, instale a versão nova por cima.
- O primeiro `app:dist` precisa de internet.
- O portátil se descompacta a cada execução, por isso abre mais devagar.

## Etapa B: idiomas

### O que foi feito
- **Domínio** (core, services, host, main):
  - `packages/core/src/i18n.ts` define um locale global com `tx(pt, en)`, `setLocale`, `getLocale` e `localeFromSystem`.
  - Todas as mensagens visíveis ao usuário passaram por `tx`: validação, resolver, operações de carreira, progressão, prontidão, ZIP, songs.json, scanner, plano e dossiê de IA, erros dos provedores, Studio e diálogos nativos.
  - Os nomes padrão criados pelo app ("Novo capítulo" / "New chapter", "(cópia)" / "(copy)") saem no idioma atual.
- **Prompts de IA:**
  - Há versões completas em inglês da pesquisa, da estruturação do dossiê, do plano e dos prompts de chatbot (dossiê e plano), além dos textos de erro do modo chatbot e dos rótulos de arte.
  - O JSON esperado e os validadores não mudaram. `PROMPT_VERSION = 2026-12-12.3`.
- **Interface (renderer):**
  - Usa `apps/desktop/src/renderer/src/i18n.ts`, com os mesmos pares inline `tx('pt', 'en')`.
  - Números e datas seguem o locale.
- **Desvio do plano:** o plano previa um catálogo por chaves (`pt-BR.ts`/`en.ts`). Optei pelos pares inline, como no core, por três motivos:
  - o compilador obriga as duas línguas em cada chamada;
  - o texto fica junto do componente;
  - não há um catálogo de centenas de chaves para manter sincronizado.

  No lugar do teste de catálogo há um teste de guarda (`apps/desktop/src/renderer/i18n.test.ts`). Ele falha se surgir texto em português fora de `tx()` em qualquer .ts/.tsx do renderer.
- **Fluxo do idioma:**
  - O `Studio` grava `app-settings.json` (`{ "locale": ... }`) na pasta de dados.
  - Na primeira execução vale o idioma do Windows (`pt*` → pt-BR, senão en). `YCS_LANG` força o idioma.
  - O renderer busca o locale antes do primeiro render, por isso não pisca em PT.
  - Ao trocar, o app grava e recarrega a janela.
- **Configurações:**
  - A tela virou "Configurações", com o cartão **Idioma / Language** no topo.
  - O idioma do texto gerado pela IA acompanha a troca só se ainda estiver no padrão do idioma anterior; um valor personalizado é mantido.
- **Correção encontrada nas capturas:** o campo de busca de artista do assistente de IA estava sem estilo, sem a classe `input`. Esse defeito já existia antes desta etapa.

### Testes
- `npx vitest run`: **16 arquivos, 178 testes passando** (eram 167). Os testes novos são:
  - `packages/core/src/i18n.test.ts` (6): `tx` e o padrão; `localeFromSystem`; validação em inglês; erros do plano e do chatbot em inglês; prompts em inglês sem trechos em PT; rótulos de arte em inglês.
  - `packages/services/src/locale.test.ts` (3): a primeira execução segue o sistema e não grava arquivo; a escolha salva prevalece; o idioma da IA acompanha só quando está no padrão.
  - `apps/desktop/src/renderer/i18n.test.ts` (2): guarda contra texto PT fora de `tx()`.
- `npm run typecheck`: limpo. `npm run app:build`: OK.
- **Capturas** nas duas línguas, com o app real e uma cópia dos dados: estante, biblioteca, as quatro abas do editor, assistente de IA, contextos, configurações, seletor de arte e diálogo de exportação. Revisei cada imagem e não sobrou português no modo EN, fora os dados do usuário.
- Uma varredura extra (`tmp/leaks.ts`, script descartável) procurou literais em PT fora de `tx()` no core, nos services, no host e no main. Sobraram só o provedor falso de testes, os pares PT da tabela de erros e o idioma padrão da IA.

### Limitações reais
- A ferramenta de linha de comando `ycs` e a documentação técnica (`docs/`) continuam em PT.
- Campanhas, contextos e descrições já criados (pelo usuário ou pela IA) ficam no idioma em que foram escritos.
- Os prompts em inglês foram verificados por teste e por leitura, mas ainda não com um chatbot real.

## Arquivos
- **Novos:**
  - `apps/desktop/electron-builder.yml`, `apps/desktop/scripts/make-icon.mjs`, `apps/desktop/build/icon.png`;
  - `packages/core/src/i18n.ts`, `apps/desktop/src/renderer/src/i18n.ts`;
  - os três arquivos de teste acima;
  - `README.en.md` e este relatório.
- **Alterados:**
  - configuração de build: `electron.vite.config.ts`, os `package.json`, `.gitignore` (`release/`) e `vitest.config.ts`;
  - `main/index.ts`, `preload`, `shared/ipc.ts`;
  - todas as telas e componentes do renderer;
  - as mensagens de core, services e host;
  - `ai/prompts.ts` e `ai/chat.ts`;
  - README.

## Como reproduzir
```cmd
npm install
npm test
npm run typecheck
npm run app:dist     :: instalador e portátil em apps\desktop\release
```
Para testar em inglês sem mexer na configuração real:
```powershell
$env:YCS_DATA_DIR="$PWD\tmp\dados-teste"; $env:YCS_LANG="en"; npm run app
```

## Teste humano pendente
1. Instalar com o `Setup.exe`, conferir que as campanhas atuais aparecem e jogar uma.
2. Abrir o `portable.exe`.
3. Em Configurações, trocar para English, navegar pelas telas e voltar para Português.
4. Opcional: usar o modo chatbot em inglês com o ChatGPT.
