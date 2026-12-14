# Versões, releases e atualizações

Guia de manutenção: como versionar, publicar, testar uma atualização e recuperar uma instalação.

## Visão geral

| Peça | Onde |
|---|---|
| Versão (fonte única) | `version` do `package.json` da raiz, sincronizada nos workspaces por `npm run release:version` |
| Notas da versão | `CHANGELOG.md`, seção `## [versão] - data` |
| Build | electron-builder: instalador NSIS, portátil e `latest.yml` (`apps/desktop/electron-builder.yml`) |
| Publicação | GitHub Actions (`.github/workflows/release.yml`), só com tag `v*` ou disparo manual |
| Onde ficam as releases | repositório **público só de binários** `MatDevBR/yarg-career-studio-releases`, separado do repositório do código. O auto-update dos apps já instalados aponta para ele |
| Atualização no app | `electron-updater` + verificação própria de assinatura Ed25519 (`apps/desktop/src/main/update/`) |

O app **não contém token nenhum**. Ele lê as releases públicas, como qualquer visitante. O token de publicação existe só nos Secrets do GitHub Actions.

### Versionamento
- O formato é semver: `MAJOR.MINOR.PATCH`. Enquanto o app estiver em Alpha, a versão leva o sufixo `-alpha.N`.
- Ordem das versões: `0.3.0-alpha.1 < 0.3.0-alpha.2 < 0.4.0-alpha.1 < 1.0.0`.
- Use `PATCH` para correções e `MINOR` para recursos novos. `1.0.0` marca a primeira estável.
- **Versões com sufixo** (`-alpha.N`, `-beta.N`) são publicadas como *pre-release*. Os apps nessas versões recebem pre-releases.
- **Uma versão estável instalada** ignora pre-releases (comportamento do electron-updater).

## Configuração única (antes da primeira release)

1. **Criar o repositório de releases.** No GitHub, crie `yarg-career-studio-releases` como **Public**.
   - Marque "Add a README": o repositório precisa de pelo menos um commit para receber tags.
   - Não coloque código nele.
2. **Criar o token de publicação.** Em GitHub › Settings › Developer settings › Fine-grained tokens:
   - *Repository access*: **apenas** `yarg-career-studio-releases`.
   - *Permissions*: **Contents: Read and write**. Nada mais.
   - *Expiration*: a menor que for prática. Renove quando vencer.
3. **Cadastrar os secrets.** No repositório do **código**, em Settings › Secrets and variables › Actions › New repository secret:
   - `RELEASES_TOKEN`: o token do passo 2.
   - `YCS_UPDATE_SIGNING_KEY`: o conteúdo de `%USERPROFILE%\.yarg-career-studio\update-signing-key.txt`.
     - Esse arquivo foi gerado por `npm run release:keygen`.
     - A chave pública correspondente já está em `apps/desktop/src/main/update/publicKey.ts`.
4. **Guardar a chave privada.** Guarde uma cópia dela num gerenciador de senhas.
   - **Se ela for perdida**, os apps já instalados não aceitarão atualizações assinadas com outra chave. Será preciso reinstalar manualmente uma versão com a chave nova.
   - **Nunca** coloque a chave privada no repositório.

## Publicar uma versão

```cmd
:: 1. Versão nova em todos os package.json (não cria tag nem commit)
npm run release:version -- 0.3.0-alpha.2

:: 2. Escreva a seção "## [0.3.0-alpha.2] - AAAA-MM-DD" no CHANGELOG.md (vira as notas no app)

:: 3. Confira localmente
npm test
npm run typecheck
npm run release:check -- v0.3.0-alpha.2

:: 4. Commit, tag e push (a tag dispara o workflow)
git commit -am "Versão 0.3.0-alpha.2"
git tag v0.3.0-alpha.2
git push origin main v0.3.0-alpha.2
```

O workflow faz, em `windows-latest`:
1. Confere a tag, a versão e o CHANGELOG.
2. Roda `npm ci`, os testes e o typecheck.
3. Roda `npm run app:dist`.
4. Assina com `scripts/release/sign.ts`.
5. Cria a release no repositório de releases, com:
   - `Setup.exe`;
   - `.blockmap`;
   - o portátil;
   - `latest.yml` (com `ycsSignature` e `releaseNotes`);
   - `SHA256SUMS.txt`.

Se algo falhar, nada é publicado. Para republicar uma tag que já existe, use **Actions › Release › Run workflow** e informe a tag. Antes, apague a release com falha no repositório de releases, se ela tiver chegado a ser criada.

Commits e pushes comuns **nunca** publicam. O workflow `ci.yml` só roda testes, typecheck e build.

## Como a atualização funciona no app

**Quando verifica**
- Só o app **instalado** se atualiza.
- Cerca de 5 s depois de abrir, o app consulta o feed, se "Verificar ao abrir" estiver ligado (padrão).
- Sem internet, nada acontece e o app segue offline. A verificação manual fica em Configurações › Sobre e atualizações.

**O que o usuário vê e escolhe**
- Ao achar uma versão nova, o app mostra as notas da versão, convertidas em texto puro.
- As opções são:
  - **Baixar e instalar**;
  - **Mais tarde**: avisa de novo na próxima abertura;
  - **Pular esta versão**: só a verificação automática respeita.

**Download e verificação**
1. O electron-updater baixa o instalador, de forma diferencial quando dá, e confere o sha512 do `latest.yml`.
2. Em seguida, o app recalcula o sha512 e confere a assinatura **Ed25519** de `{app, arquivo, versão, sha512}` com a chave pública embutida.
3. Se falhar, o arquivo é apagado e nada é instalado.

**Instalação**
- **Reiniciar e instalar agora** ou **Instalar ao fechar o app**.
- O instalador roda no modo atualização: pula as páginas e mantém a pasta e os atalhos.
- Antes de instalar, o app grava `pendingInstall`. Se na abertura seguinte a versão não tiver mudado, ele avisa que a instalação não foi concluída.

**Portátil**
- Não se atualiza sozinho.
- Avisa e abre a página da release.

**Logs**
- `%APPDATA%\YARG Career Studio\logs\updater.log`.
- O cache de download do electron-updater fica em `%LOCALAPPDATA%\@ycsdesktop-updater`.

## Dados do usuário e migrações

| O quê | Onde | Atualizar/desinstalar apaga? |
|---|---|---|
| Programa | `%LOCALAPPDATA%\Programs\YARG Career Studio` | é substituído |
| Campanhas, capas, biblioteca, pastas de músicas, contextos, configurações, idioma | `%APPDATA%\YARG Career Studio\studio` | **não** |
| Chaves de API (criptografadas pelo Windows) | `%APPDATA%\YARG Career Studio\secrets.bin` | **não** |
| Backups automáticos | `%APPDATA%\YARG Career Studio\backups` | **não** |
| Progresso das campanhas no jogo | pastas do próprio YARG (o app só lê) | **não** |

**Versão dos dados**
- O arquivo `studio/data-version.json` guarda `dataVersion` (formato dos dados) e `lastAppVersion`.
- Na primeira abertura de uma versão nova do app, ou com dados mais antigos, acontece em ordem:
  1. Backup completo (`studio/` e `secrets.bin`) em `backups/<data>-v<versão anterior>/`. Os 5 mais recentes ficam guardados.
  2. As migrações, em ordem (`packages/services/src/migrations.ts`, lista `MIGRATIONS`).
  3. Se uma migração falhar, a pasta é restaurada do backup e o app explica o erro.
- **Dados mais novos que o app** (downgrade): o app **recusa abrir** para não corromper. Instale a versão mais nova.

**Para criar uma migração**
1. Suba `DATA_VERSION`.
2. Acrescente `{ to, description, run }` em `MIGRATIONS`.
3. Escreva o teste em `migrations.test.ts`.
4. Nunca apague dados do usuário numa migração: transforme e preserve campos desconhecidos.

## Desenvolvimento sem afetar o app instalado

| | App instalado / portátil | Código-fonte (`npm run app`, `Abrir Career Studio.cmd`) |
|---|---|---|
| Dados | `%APPDATA%\YARG Career Studio` | `%APPDATA%\YARG Career Studio (dev)` |
| Atualizações | ligadas | desligadas |
| Identificação | — | selo **DEV** na barra lateral e no título |

- Os dois podem ficar abertos ao mesmo tempo.
- Para testar o código com as suas campanhas reais, rode `npm run dev:seed`. Ele **copia** os dados do app instalado para a pasta dev; o original nunca é alterado. Para substituir uma cópia anterior, use `npm run dev:seed -- --force`, que faz backup da pasta dev antes.
- `YCS_DATA_DIR=<pasta>` isola tudo numa pasta de teste: dados, `<pasta>-userdata` e `<pasta>-backups`.

## Testar uma atualização sem publicar

Este teste roda inteiro na máquina, com um **feed local** e uma **chave de teste**. A chave de produção não é usada.

```powershell
# 1. Chave de teste (tmp/update-test-key, ignorada pelo git)
npm run release:keygen -- --test

# 2. Build da versão atual (a "instalada") e de uma versão maior só para o teste
npm run app:dist
cd apps\desktop
npx electron-builder --win nsis --publish never -c.extraMetadata.version=0.3.0-alpha.99 -c.directories.output=../../tmp/upd/release-next
cd ..\..

# 3. Feed: instalador + blockmap + latest.yml da versão nova, assinados com a chave de teste
mkdir tmp\update-feed
copy tmp\upd\release-next\*.exe tmp\update-feed\ ; copy tmp\upd\release-next\*.blockmap tmp\update-feed\ ; copy tmp\upd\release-next\latest.yml tmp\update-feed\
$env:YCS_ALLOW_TEST_KEY='1'; $env:YCS_UPDATE_SIGNING_KEY=(Get-Content tmp\update-test-key\private.txt)
npx tsx scripts/release/sign.ts tmp\update-feed
npm run release:local-feed -- tmp\update-feed 8787      # deixe rodando

# 4. Em outro terminal: abra a versão atual apontando para o feed local
$env:YCS_UPDATE_FEED_URL='http://127.0.0.1:8787/'
$env:YCS_UPDATE_PUBKEY=(Get-Content tmp\update-test-key\public.txt)
$env:YCS_DATA_DIR="$PWD\tmp\dados-teste"
& "apps\desktop\release\win-unpacked\YARG Career Studio.exe"
```

- O app mostra a faixa **MODO DE TESTE DE ATUALIZAÇÃO**. O feed e a chave de teste só valem com as duas variáveis definidas juntas.
- A partir do `win-unpacked` dá para testar a verificação, as notas, o download e a assinatura. Para testar a **instalação** de fato, instale antes a versão atual com o `Setup.exe` e abra o app instalado com as mesmas variáveis.
- **Teste negativo:** altere um caractere de `ycsSignature` no `latest.yml` do feed. O app tem que recusar e apagar o download.

Teste real de ponta a ponta: publique `alpha.N` e instale. Depois publique `alpha.N+1` e use o app instalado.

## Recuperar uma instalação

1. **A atualização falhou ou o app não abre:** baixe o `YARG-Career-Studio-Setup-<versão>.exe` da página de releases e execute por cima. Ele reinstala o programa e mantém os dados.
2. **Ainda com problema:** desinstale em Configurações do Windows › Aplicativos e instale de novo. A desinstalação **não** apaga `%APPDATA%\YARG Career Studio`.
3. **Dados danificados:** feche o app e restaure um backup:
   1. Renomeie `%APPDATA%\YARG Career Studio\studio` para `studio-com-problema`.
   2. Copie `backups\<escolhido>\studio` para `%APPDATA%\YARG Career Studio\studio`.
   3. Se precisar das chaves, copie também `backups\<escolhido>\extra\secrets.bin` para `%APPDATA%\YARG Career Studio\`.
4. **"Os dados foram gravados por uma versão mais nova":** você instalou uma versão antiga por cima de uma mais nova. Instale a versão mais recente, ou restaure um backup feito antes da atualização (passo 3).
5. **Atualização recusada por assinatura:** não force. Baixe o instalador manualmente da página oficial e confira o hash com o `SHA256SUMS.txt` da release:

   ```powershell
   Get-FileHash .\YARG-Career-Studio-Setup-<versão>.exe -Algorithm SHA256
   ```

Diagnóstico: `%APPDATA%\YARG Career Studio\logs\updater.log`.

## Assinatura de código (Authenticode) e SmartScreen

Hoje os executáveis **não têm assinatura Authenticode**.

**Efeitos**
- Na primeira instalação baixada pelo navegador, o Windows SmartScreen mostra "O Windows protegeu o computador". O usuário segue por **Mais informações › Executar assim mesmo**.
- Atualizações baixadas pelo próprio app não vêm do navegador. A autenticidade delas é garantida pela assinatura Ed25519, independente de certificado.

**Opções para assinar no futuro**

| Opção | Notas |
|---|---|
| Certificado OV de uma autoridade certificadora | Desde 2023 a chave precisa ficar em token físico ou HSM na nuvem. A reputação no SmartScreen é construída com downloads ao longo do tempo. |
| Certificado EV | Mais caro. Desde 2024 também não dá reputação imediata no SmartScreen. |
| Azure Trusted Signing | Serviço gerenciado da Microsoft, mensal. A elegibilidade para pessoa física e o país precisam ser conferidos no momento da contratação. |
| SignPath Foundation | Gratuito para projetos **open source públicos**. Aplicável se o código virar público. |

Para ligar a assinatura, configure `win.signtoolOptions` (ou `azureSignOptions`) no `electron-builder.yml` e passe o certificado ou as credenciais por secrets no workflow. Com o Authenticode ativo, defina também `publisherName`, para o electron-updater conferir o editor. A verificação Ed25519 continua valendo.
