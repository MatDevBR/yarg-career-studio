# Relatório 0.3.0-alpha.1: versionamento, atualização e releases

Commit de segurança antes desta etapa: `0e0daa3` (branch `feature/updates`), com instalador, idiomas e arte com IA.

## Decisões

**Atualizador: electron-updater**
- É do mesmo ecossistema do electron-builder já usado. Lê o `latest.yml`, baixa de forma diferencial e confere o sha512. Executa o NSIS no modo atualização, que pula as páginas e mantém pasta e atalhos.
- Fica embutido no bundle do main. O pacote continua sem `node_modules`: conferido que `out/main` só faz `require` de builtins e do `electron`.
- Nenhuma outra dependência nova. A assinatura usa `node:crypto`.

**Autenticidade sem certificado pago**
- O workflow acrescenta ao `latest.yml` o campo `ycsSignature`. É uma assinatura Ed25519 de `{app, arquivo, versão, sha512}`.
- O app recalcula o hash do arquivo baixado e confere a assinatura com a chave pública embutida.
- **Desvio do plano:** o plano previa arquivos `.sig` separados. No código do electron-updater 6.8.11 que está instalado, o gancho `verifyUpdateCodeSignature` só roda quando há `publisherName` (Authenticode). Por isso:
  - a verificação é feita depois do download, antes de liberar a instalação, com `autoInstallOnAppQuit` desligado até lá;
  - a assinatura vai dentro do `latest.yml`, junto com as notas. É um download a menos e é o mesmo arquivo que o electron-updater já lê.

**Onde ficam as releases**
- Repositório **público só de binários**: `MatDevBR/yarg-career-studio-releases`. Assim o app não precisa de token; o código continua privado.
- O token de publicação fica só nos Secrets do Actions.

**Versão**
- `0.3.0-alpha.1`, com a raiz como fonte única. `npm run release:version` sincroniza os 6 `package.json`.
- O `CHANGELOG.md` é a fonte das notas.

**Dados**
- `studio/data-version.json` guarda o formato dos dados e a última versão do app.
- Backup automático completo (`studio/` e `secrets.bin`) na troca de versão, com os 5 mais recentes guardados.
- Migrações ordenadas, com restauração do backup se uma falhar.
- O app recusa dados de uma versão mais nova.
- `app-settings.json` passou a ser gravado mesclando com o que já existe, sem descartar campos.

**Dev × produção**
- O código-fonte usa `%APPDATA%\YARG Career Studio (dev)`, mostra o selo DEV e não se atualiza.
- `npm run dev:seed` copia os dados reais para a pasta dev.
- `YCS_DATA_DIR` isola tudo: dados, `userData`, logs e backups.

## Testes
- `npx vitest run`: **19 arquivos, 204 testes passando** (eram 178).
- `YCS_NO_FIXTURES=1 npx vitest run`, que simula o CI sem as fixtures privadas: **10 arquivos, 75 testes passando**. Os 9 arquivos que dependem de `fixtures/` são pulados, com aviso.
- Testes novos:
  - `packages/services/src/update/update.test.ts` (10): semver; assinatura válida e adulterada (versão, hash, arquivo, chave); arquivo baixado com hash divergente; notas HTML e markdown viram texto sem tags nem scripts; regras de pular e adiar; instalação pendente.
  - `packages/services/src/migrations.test.ts` (8): primeira execução; pasta antiga recebe backup completo (com `secrets.bin`) sem alterar nada; mesma versão sem backup e versão nova com backup; recusa de downgrade; migrações em ordem; falha com restauração; rotação dos 5 backups; `Studio` grava preferências sem perder campos.
  - `scripts/release/version.test.ts` (8): versões sincronizadas; seção no CHANGELOG; feed do builder igual ao do app; nenhum token ou chave privada no código; `latest.yml` (leitura, assinatura e notas); assinatura do workflow confere com a verificação do app.
- `npm run typecheck`: limpo; agora inclui `scripts/`.
- `npm run app:dist`: gera `Setup-0.3.0-alpha.1.exe`, `.blockmap`, o portátil e o `latest.yml`. O `resources/app-update.yml` aponta para o repo de releases.

**Ponta a ponta local, sem instalar nada**
- Montagem do teste:
  - app `0.3.0-alpha.1` empacotado (`win-unpacked`);
  - feed local com uma `0.3.0-alpha.2` assinada com a chave de teste;
  - dados de teste isolados.
- Verificado com capturas:
  1. A verificação automática achou a alpha.2 e abriu o diálogo com as notas.
  2. A seção Sobre mostra versão, canal, modo, pastas e a faixa de modo de teste.
  3. "Baixar e instalar" baixou e verificou, e a tela mostrou "Reiniciar e instalar agora / Instalar ao fechar".
  4. Com um caractere de `ycsSignature` trocado, o download foi recusado, o arquivo apagado e a mensagem apareceu.
  5. Feed inacessível na verificação manual: "Sem conexão…" e o app segue normal.
  6. `pendingInstall` de uma sessão anterior gera o aviso "instalação não concluída" e é limpo depois, preservando o resto das configurações.
  7. Modo dev: selo DEV, "Desenvolvimento (dados separados)" e atualizações desligadas.
- `dev:seed` testado com um `APPDATA` falso: copia; recusa sem `--force`; com `--force` faz backup antes.
- **Não testado:**
  - a **instalação** em si (clicar em "Reiniciar e instalar agora"), que exige instalar na máquina;
  - o workflow no GitHub, que depende do repo de releases e dos secrets.

## Limitações reais
- O primeiro teste de atualização real depende de você:
  1. criar o repo de releases e os secrets;
  2. publicar a alpha.1 e instalá-la;
  3. publicar uma alpha.2.
- Sem Authenticode: o SmartScreen avisa na primeira instalação. Comparação das opções de certificado em `docs/RELEASES.md`.
- O portátil não se atualiza; ele só avisa e abre a página.
- Se a chave privada de assinatura for perdida, os apps instalados não aceitam atualizações com outra chave. Seria preciso reinstalar manualmente.
- **Se você instalou o `Setup-0.3.0.exe` da etapa anterior:**
  - ele não tem atualizador;
  - pelo semver, `0.3.0` é maior que `0.3.0-alpha.1`.

  Instale manualmente o `Setup-0.3.0-alpha.1.exe` por cima. Os dados são mantidos. A partir dele, as atualizações passam a funcionar.
- O cache de download do electron-updater fica em `%LOCALAPPDATA%\@ycsdesktop-updater`. O nome vem do nome do pacote `@ycs/desktop`.

## Arquivos
**Novos**
- `apps/desktop/src/main/update/updater.ts`, `apps/desktop/src/main/update/publicKey.ts`
- `apps/desktop/src/shared/update.ts`
- `apps/desktop/src/renderer/src/components/Updates.tsx`
- `packages/services/src/migrations.ts`
- `packages/services/src/update/{semver,signature,notes,policy}.ts` e os testes
- `scripts/release/{lib,sign,keygen,set-version,check-release,local-feed}.ts`, `scripts/release/version.test.ts`
- `scripts/dev-seed.ts`
- `.github/workflows/{ci,release}.yml`
- `CHANGELOG.md`, `docs/RELEASES.md`, este relatório

**Alterados**
- `apps/desktop/src/main/index.ts`: dev/prod, guarda de dados, updater e IPC
- `shared/ipc.ts`, `preload`
- `App.tsx` (selo DEV, aviso e atalho de atualização), `AiSettings.tsx` (seção Sobre), `styles.css`, `Icon.tsx`
- `packages/services/src/{studio,index}.ts`
- `electron-builder.yml` (`publish`)
- `package.json`: scripts `release:*` e `dev:seed`, versões `0.3.0-alpha.1`
- `vitest.config.ts`, `tsconfig.json`
- `README.md`, `README.en.md`, `Abrir Career Studio.cmd`

## Como reproduzir
```cmd
npm install
npm test
npm run typecheck
npm run app:dist
```
O teste de atualização local está em `docs/RELEASES.md` › Testar uma atualização sem publicar.
