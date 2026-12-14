# YARG Career Studio — Especificação técnica e de produto

**Data de referência:** 11/12/2026 · **Plataforma inicial:** Windows · **Motor:** YARG, instalação existente · **Estado:** protótipo validado manualmente; aplicativo a desenvolver.

## 1. Visão e motivação

O criador usa YARG com bateria eletrônica MIDI e prefere Pro Drums Hard com velocidade de rolagem do Expert. Quickplay, mesmo com centenas de charts, perdeu parte do apelo por não ter objetivos. Ao criar uma campanha por eras de Twenty One Pilots, passou a tocar músicas que normalmente ignorava e a querer concluir uma jornada. A vantagem competitiva não é uma engine nova: é transformar o mesmo conteúdo em jogos com começo, meio, fim, identidade e progresso persistente.

O Career Studio será simultaneamente **editor/gerador de campanhas**, **biblioteca de jogos personalizados** e **launcher**. A interface inicial deve apresentar capas, progresso (quando for possível ler com segurança), ações Jogar, Continuar, Editar, Exportar e Criar jogo. O usuário quer uma única instalação de YARG e biblioteca compartilhada, sem duplicar músicas nem precisar criar um fork para cada banda. A Steam é uma integração secundária: cada atalho chama o Career Studio com um identificador de campanha e ele inicia o YARG. Não se deve exigir que Steam esteja instalada para usar o app.

### Tipos de campanha
- Artist Collection: Rock Band: Twenty One Pilots, Linkin Park, Bring Me The Horizon, Turnstile, Spiritbox etc.; por álbum, época ou dificuldade.
- Legacy Collection: recriar setlists/tier order de Guitar Hero III, GH World Tour, Rock Band 1–4 etc., com dados de referência verificáveis, correspondências na biblioteca e ausências explícitas. Adaptar para instrumentos adicionais quando há charts; não prometer reprodução integral de duelos, poderes, escolhas narrativas ou cenários originais.
- Original Collection: campanhas por gênero (rock brasileiro, metalcore, pop punk), desafios de bateria, favoritas, seleção manual e progressão de aprendizado.

### Escopo deliberado
Manter os personagens e venues 3D originais do YARG. Não exigir vídeo sincronizado por faixa nem modelos 3D de cada banda. O usuário descartou o fluxo de cortar 40 vídeos por campanha por custo de trabalho e por preferir a estética de bonecos dos jogos clássicos. Arte, textos e highway devem ser reaproveitáveis por campanha. Não construir um editor de charts completo na primeira versão. Não depender de IA para a operação básica.

## 2. O que aprendemos no protótipo real

Legenda: **V** = verificado por teste do usuário ou inspeção de arquivo; **P** = proposto / não validado; **I** = investigar na build alvo. A fixture não prova que todo campo serializado tenha efeito no jogo.

| Recurso | Estado e evidência |
|---|---|
| Career Presets | V. Settings > Presets > Preset Type: Career Presets > Import/Export. Acesso por Game Modes > Career. |
| Pacote .preset | V. ZIP com preset.json e background.png, no caso real. |
| 40 músicas | V. Usuário confirmou após correções de Trench e Shy Away; não significa que zerou as 40. |
| Pro Drums | V. Gameplay e seleção Hard funcionam. |
| Estrelas/desbloqueios | V. Vessel e Blurryface tocados; Trench liberado. |
| Save | V. Progresso reapareceu ao desativar o perfil extra do GameSir. |
| Mensagens de desbloqueio | V. Usuário viu mensagem ao liberar Trench. |
| Mensagens de conclusão | I. Campo preenchido, exibição independente não confirmada. |
| Fundo principal | V. Imagem incorporada; YARG escurece e altera perceptivelmente cores. |
| Highway | V. Texturas importadas; só aparecem no gameplay depois de atribuir o preset ao perfil. |
| Highway por campanha | P. Não encontramos suporte no preset da carreira; launcher deve aplicar/restaurar ou usar integração suportada. |
| VenueSize | V como configuração e campo; efeito exato de seleção do palco não isolado/testado. |
| Tier Setlist / Career Setlist | V como opções de editor; comportamento sequencial não validado. Fixture usa SingleSong; usuário voltou ao menu a cada faixa. |
| CompletionCount | V como opção; semântica e enum serializado exigem export real/código. |
| Fundo individual por tier / recompensa mídia | I. Campos presentes, mas editor b4472 não oferece opções; efeito não demonstrado. |
| Vídeo por música | V. Usuário confirmou teste de video.mp4 na pasta da faixa. Não priorizar. |
| Direct launch da campanha | I. Não há argumento de carreira confirmado nesta documentação; ainda não implementado. |
| Arte e atalhos Steam | P. Não implementados. |

Builds observadas: Nightly **b4470 (4b5c5307)** e **b4472 (6eeb988a)**, Direct3D11. Stable era usada para referência de configurações de bateria. Não assumir que master, dev, Nightly e Stable têm o mesmo formato. Fixar build/commit nas verificações e criar adaptadores de compatibilidade.

### Linha do tempo das iterações
- V1–V3: tentativa de gerar setlists a partir de songs.json; problemas de Song Tuple/ShortName; aprendemos a usar exportações de músicas selecionadas no editor como amostras de referência. V3 inicialmente considerada correta, mas erros apareceram quando capítulos desbloquearam.
- V4 Visual Test: inserção de fundo em ZIP; escurecimento e tonalidade azul/esverdeada pelo menu; tentativa de compensar exposição.
- V4.1 Enhanced: novo ID em relação à V3; balanceamento das estrelas, títulos narrativos, VenueSize e mensagens. O conteúdo musical não mudou.
- Trench Fix: troca de Source de `3rs` para `customs` nas 11 faixas de Trench, preservando os IDs. Shy Away Fix: mesma troca em Shy Away. O usuário confirmou reconhecimento de todas as faixas após essa correção.
- V5 Narrative: nome definitivo, descrições, textos de desbloqueio e conclusão. Paletas de cores descritas eram direção de arte, não cores aplicadas à interface.
- V5.1 Visual: fundo substituído; JSON igual ao V5, confirmado por comparação local. Highway personalizada criada separadamente e atribuída ao perfil; arte de menu ainda escura. Teste real de vídeo por faixa; decisão de manter cenas 3D.
- Recompensas: editor não possui campos de mídia expostos na build observada. Não forçar enums desconhecidos; guardar coleção de artes como recurso futuro.

## 3. Fluxo do produto

### Onboarding
Detectar instalações YARG/YARC Launcher com seletor manual como fallback. Confirmar exe, versão/build, canal (Stable/Nightly), data path e pastas de songs. Mostrar guia para exportar lista pelo menu Settings / File Management / Export Songs (nomes podem variar; selecionar JSON); oferecer importação do arquivo existente. Nunca copiar dados entre canais automaticamente. Exibir número de entradas, faixas distintas, duplicatas e metadados ausentes. A seleção de biblioteca local é opcional no MVP, mas necessária para resolver referências completas quando o JSON é insuficiente.

### Wizard de criação (manual e assistido)
1. Nome, tipo, artista(s), idioma, instrumento preferido e dificuldade alvo. Não confundir preferência do projeto com restrição de dificuldade implementada no YARG.
2. Biblioteca: filtros de título, artista, álbum, gênero, playlist, charter, duração e instrumento/dificuldade quando conhecidos. Distinguir música de versão/chart. Selecionar um chart por faixa por padrão; duplicatas deliberadas permitidas.
3. Estrutura: capítulos arrastáveis, ordem das músicas, divisão por álbuns ou dificuldade, capítulos bônus. Criar capítulo vazio, duplicar, mover, renomear e excluir com confirmação. Oferecer templates clássicos e ordenação cronológica determinística.
4. Progressão: critério, estrelas/requisitos, tamanho de venue, descrição, desbloqueio, sessão; validação da alcançabilidade. Preview do fluxo e contagem máxima nominal por capítulo. Default `SingleSong` até validar setlists.
5. Identidade: importar ou gerar imagem de campanha, capa, hero, logo, ícone, highway; prévia considerando legibilidade do YARG, não prometer recolorir menus. Pode pular tudo. Recompensas conceituais opcionais, sinalizadas como não suportadas nativamente.
6. Revisão: lista de referências resolvidas, ambíguas e ausentes, requisitos, preview e diff; opção corrigir manualmente via escolha de chart. Bloquear exportação por padrão quando houver referências sem resolução; permitir rascunho explícito com aviso.
7. Exportar .preset, instalar/importar pela interface do YARG ou integração validada, salvar projeto na estante, criar manifesto opcional. Instalação não deve mudar IDs de campanha existente sem intenção.

### Estante / launcher
Cards com capa, nome, coleção, faixa/tiers, última sessão, status de instalação, progresso se verificado, e botões. Selecione campanha → Jogar. Configuração visual por campanha, mas perfil base compartilhado para não perder saves. Controle de concorrência: uma sessão gerenciada por vez para a mesma instalação/data path. Ações de manutenção: localizar YARG, verificar arquivos, editar, duplicar como nova campanha, remover projeto sem apagar músicas/saves automaticamente.

## 4. Contrato de arquivos: o que realmente temos

### 4.1 Exportação songs.json
Array de objetos. Fixture original: 641 charts, 609 pares artista+título distintos por casefold, 153 artistas distintos pela mesma regra; 41 entradas de Twenty One Pilots, sendo 40 títulos distintos. A contagem por banda não é sinônimo de faixas únicas, nem prova de disponibilidade de Hard.

Campos observados: `Name`, `Artist`, `Album`, `Playlist`, `Genre`, `Charter`, `Year`, `songlength` (milissegundos), `chartsAvailable` (inteiro bitmask) em todos; `conID` em 250 entradas. Não existe `Source`, `ShortName` ou caminho da música nessa exportação. `Playlist` é agrupamento, NÃO é Source. `conID` não é automaticamente ShortName. `chartsAvailable` não deve ser interpretado como dificuldade numérica: verificar enum/bit packing no código da versão e usar amostras. Até lá, instrumento/dificuldade desconhecidos devem aparecer como desconhecidos, não como ausentes.

Exemplo real: `{"Name":"Ode to Sleep", "Artist":"twenty one pilots", ...}`. O JSON inteiro está disponível em `fixtures/songs.json`.

### 4.2 Pacote .preset
A fixture é um ZIP convencional; leia `preset.json` (UTF-8) e mídia referenciada. Não basta renomear um JSON para .preset. Preserve campos não reconhecidos e assets existentes ao editar. Validar CRC, limites de tamanho, nomes relativos sem travessia de diretório e ausência de entradas duplicadas, extensões e dimensões da mídia; não executar conteúdo de um pacote. Ao reempacotar, mantenha entradas na raiz como no export real. Outros formatos de preset devem ser inspecionados separadamente.

Raiz real: `Title`, `Description`, `BackgroundImageName`, `Source`, `Version`, `Name`, `Id`, `Type`, `Tiers`. `Type="Career"`, `Version=1`, `Source="mat_top"` no piloto (não confundir com SongTuple.Source). UUID da campanha V4.1–V5.1: `5924acf4-c768-4ed3-9212-ce75ceeeb52f`. V3 tinha outro UUID; ao atualizar uma campanha já jogada, não gerar novo ID. Campanha nova deve ter ID novo. A fixture deve ser lida como referência, não importada automaticamente sobre a campanha em uso.

Tier real: `Name`, `Id`, `Description`, `Songs`, `CustomUnlockText`, `BackgroundImage`, `CompletionBonusText`, `CompletionBonus`, `MediaFilename`, `VenueSize`, `VenueHint`, `UnlockType`, `UnlockCriteria`, `CompletionMode`, `IsBonus`.

Song real: `Id`, `SongId`, `SongHash`, `ShortName`, `SongTuple`, `Identifier`, `Description`. `Id` identifica a entrada de campanha, não o chart. Preservar IDs de tiers e songs existentes ao editar; não reutilizar IDs entre entradas na mesma campanha. `Description` é fallback de exibição, não chave de busca.

Exemplo real de identificação por tupla (campos do item, omitido Id por brevidade):
```json
{
  "SongId": null,
  "SongHash": "0000000000000000000000000000000000000000",
  "ShortName": null,
  "SongTuple": {"Artist":"Twenty One Pilots","Title":"Neon Gravestones","Source":"customs","Charter":"ThreeAreEss"},
  "Identifier":"SongTuple",
  "Description":"Neon Gravestones"
}
```
Exemplo alternativo validado: Stressed Out usa `Identifier: "ShortName"`, `ShortName: "1020145"`, `SongTuple: null`, `SongId: null`, mesmo hash zero do exemplo anterior. Não inventar shortname numérico, e não considerar hash zero como identificação real.

Enums efetivamente gravados no piloto: `UnlockType="StarCount"`, `CompletionMode="SingleSong"`, `CompletionBonus="None"`; `VenueSize` = `NotSpecified`, `Starter`, `Small`, `Medium`, `Large`, `Epic`. A UI também oferece Star Count / Completion Count e Individual Songs / Tier Setlist / Career Setlist. Não inferir os valores serializados dos demais enums sem fonte/export. `BackgroundImage`, `MediaFilename`, `VenueHint` estão null na fixture; não tentar adivinhar enum para imagem/vídeo. `CustomUnlockText` null no primeiro tier, strings nos seguintes; `CompletionBonusText` preenchido em todos, `CompletionBonus` None.

### 4.3 Resolver charts — principal risco técnico
O fluxo manual que funcionou: no editor, selecionar a música real no acervo e usar Song Tuple com os quatro valores corretos (Artist, Title, Source, Charter) ou ShortName genuíno. O YARG usa metadados próprios, incluindo IDs internos de Source. Um artista em branco no editor pode indicar que a combinação anterior não resolveu o chart; não significa que o JSON tinha Artist vazio. Trench e Shy Away foram exatamente esse caso.

Exemplos reais na campanha final:
- Car Radio / Holding on to You / Ode to Sleep: `twenty one pilots`, `ccc`, `Hoph2o`.
- Ride: `twenty one pilots`, `rb4_dlc`, `Harmonix, Rhythm Authors`.
- Fairly Local: `Twenty One Pilots`, `3rs`, `ThreeAreEss`.
- Neon Gravestones: `Twenty One Pilots`, `customs`, `ThreeAreEss` (a origem `3rs` falhou).
- Shy Away: `Twenty One Pilots`, `customs`, `No_Soy_Yuri, ThreeAreEss` (a origem `3rs` falhou).
- Stressed Out: ShortName `1020145` (não derivado automaticamente de conID).

**Não mapear Source por charter.** O mesmo autor usa origens diferentes. Não trocar capitalização, pontuação, diacríticos ou ordem dos autores no payload final por conveniência. Normalização é aceitável para busca e sugestões, mas preserve metadados originais confirmados. Use fuzzy matching apenas para propor candidatos. Não selecionar automaticamente se houver ambiguidade; permitir escolher versão/dificuldade. Use metadados de origem reais: investigar leitura do cache/banco do YARG via código oficial e/ou exportações enriquecidas, ou scanner para pastas song.ini + notes.mid/chart, .sng e CON conforme suporte de biblioteca confiável. Não prometer que ler song.ini resolve automaticamente o Source efetivo em todos os formatos. Evitar engenharia reversa de binários sem necessidade. Em caso de conflito, seleção/exportação do próprio editor é a referência de validação. Cache local de mapeamentos confirmados por chart e versão; não aplicar correção global por banda/autor.

## 5. Campanha piloto — referência definitiva

Nome: **Rock Band: Twenty One Pilots**. Slogan: *Six Eras. One Journey.*. Seis eras e Encore, 40 faixas, máximo nominal 200 estrelas regulares (5 por faixa, sem pressupor como gold stars contam). Requisitos cumulativos: não equivalem à conclusão de todos os capítulos anteriores. O desbloqueio de Encore pode acontecer antes de todas as faixas principais estarem concluídas; não afirmar que 150 estrelas implica 100%.

| Capítulo | Faixas | Estrelas para desbloquear | VenueSize | Setlist em ordem |
|---|---:|---:|---|---|
| Vessel — The Beginning | 3 | 0 | Starter | Car Radio; Holding on to You; Ode to Sleep |
| Blurryface — The Rise | 9 | 10 | Small | Stressed Out; Ride; Fairly Local; Doubt; Polarize; We Don't Believe What's on TV; Tear in My Heart; Message Man; Lane Boy |
| Trench — Welcome to Trench | 11 | 46 | Medium | Neon Gravestones; Bandito; Chlorine; My Blood; The Hype; Nico and the Niners; Cut My Lip; Morph; Pet Cheetah; Jumpsuit; Levitate |
| Scaled and Icy — The Colorful Escape | 3 | 90 | Medium | Redecorate; Shy Away; The Outside |
| Clancy — The Rebellion | 8 | 102 | Large | Lavish; Backslide; Routines in the Night; Midwest Indigo; Overcompensate; Next Semester; Vignette; Navigating |
| Breach — The Final Chapter | 4 | 134 | Epic | RAWFEAR; The Contract; City Walls; Drum Show |
| Bonus Tracks — The Encore | 2 | 150 | Epic | Heathens; Level of Concern |

Todos SingleSong, StarCount; apenas Encore com IsBonus true. As descrições e textos atuais estão integralmente em `TOP-final.json`. Requisitos propostos para novos projetos devem respeitar o máximo alcançável nas faixas anteriores (considerando semântica da build e bônus); avisar caso um tier exija 100% das estrelas ou tenha pouca margem. Permitir escolher dificuldade de progressão sugerida, por exemplo média de 3 ou 4 estrelas por faixa anterior, sem reescrever o jogo.

## 6. Perfil, save e segurança de dados

O usuário constatou que ativar GameSir como segundo perfil fez a campanha parecer zerada; ao desativá-lo, as estrelas voltaram. A hipótese operacional é que a chave de save combina campanha e conjunto de perfis ativos; verificar implementação exata no código da build. Não criar um perfil de bateria por campanha só para trocar highway, porque mudaria identidade do save. Sempre mostrar o perfil ativo e a campanha correta; não confundir ausência de save com erro ou progresso zero.

Locais Windows observados/referenciados durante o teste: `%USERPROFILE%\AppData\LocalLow\YARC\YARG\release` e `...\nightly`; subpastas `profiles`, arquivos `profiles.json`, `bindings.json` (sistema anterior). `scores\scores.db` e tabelas `CareerSaves`, `CareerSaveProfiles`, `CareerSongCompletions`, `CareerTierProgress` foram identificados na investigação anterior, mas não recebemos o banco do usuário neste handoff. Confirmar caminho e esquema diretamente na instalação/código antes de usar. Ler somente com conexão read-only e snapshots coerentes com WAL se necessário; nunca gravar scores ou desbloquear artificialmente. O app deve funcionar sem ler progresso se o esquema não for reconhecido. Estatística de campanha não pode ser calculada a partir de recordes de Quickplay sem confirmação.

A Stable e a Nightly tinham sistemas diferentes de bindings. Copiar `release/profiles` para `nightly/profiles` após renomear o anterior como backup acionou migração no ambiente do usuário. Dois endpoints MIDI (Drum 0 All Channels e Drum 9) duplicavam eventos; manter só o primeiro resolveu. Remover bindings de navegação da bateria evitou interferência durante gameplay, deixando GameSir para menus sem ativar um segundo jogador. Closed Hi-Hat MIDI 42 e Open Hi-Hat MIDI 46 devem estar associados também a FourLane Yellow Cymbal no caso testado; o campo de articulação sozinho não resolveu. Stable usava PressPoint 0,2755905 (35/127), debounce 25 para ambos, mas interpretação na Nightly não foi comprovada. Não impor ajustes de bateria em instalações de outros usuários. Exportar .yargbinds se possível. Note Speed 5.0, Highway Length 1.0 e Disable Reduce Note Speed by Difficulty refletem a preferência do piloto, não um default universal. Não tocar em bindings nem calibragem na rotina de launch visual.

## 7. Identidade visual e assets

### Menu de carreira
O fundo real V5.1 mede 1600×1440 (RGB); o menu exibe arte em painel esquerdo, sobrepondo título e descrição, com forte escurecimento/tonalidade azul-esverdeada. A imagem inicial widescreen foi pouco visível; uma composição mais próxima do painel com integrantes em destaque embaixo melhorou a identificação, mas permaneceu escura. Permitir preview/crop e ajuste de exposição, preservar área superior para texto. Não prometer que prévia externa reproduz o shader do jogo. `BackgroundImageName` aponta para `background.png` na raiz do ZIP. As cores de menus e dos tiers não foram modificadas. A direção de arte por era é um conceito, não funcionalidade atual do preset.

### Highway
Settings > Presets > Highway Presets > Copy/Rename > Custom Background Texture e Custom Side Texture (Highlighted in SP). Depois, em Profiles, atribuir Highway Preset ao perfil Bateria; editar a prévia não basta. Texturas reais: background 512×1024 RGB, side 128×1024 RGBA, incluídas. São dimensões experimentais, não requisitos universais. Para preservar leitura das notas, evitar alto contraste na área central e excesso de vermelho que mascare a nota vermelha. O YARG oferece Background Base Color 1/2, Pattern Color, Groove Base Color 1/2, Groove Pattern Color, Note Height, Base/Side Texture Waviness; mudanças devem ser feitas em preset duplicado. Valores de design sugeridos: #101010, #241313, #9B2020, #241B08, #302409, #D9B328, waviness 0; não obrigatórios nem garantia de renderização. Para automatizar, obter export real do preset de highway, schema, ID e referência no perfil da build atual; fixture PNG não equivale a preset completo.

### Capa e biblioteca
Criar campos de assets separados: capa vertical (alvo 600×900), horizontal (920×430), hero (3840×1240), logo PNG transparente, ícone (512×512 como master e conversão ICO se necessário). Dimensões são convenções propostas, verificar limites da Steam e gerar variantes conforme cliente. Usar arte original/autorizada, permitir crop, upload, geração e reuso. Não publicar mockups como capturas reais. Slogan do piloto: Six Eras. One Journey. Paleta geral preto/vermelho/amarelo; Vessel branco/cinza/azul, Blurryface vermelho/preto, Trench amarelo/verde militar, Scaled and Icy rosa/azul pastel, Clancy fogo/vermelho/amarelo, Breach tons escuros/vermelho, Encore dourado.

### Recompensas (opcionais, após MVP)
Separar mensagem de desbloqueio de conquista por conclusão; o primeiro não prova que todas as músicas do capítulo foram jogadas. Ideia: cards por era, imagens e textos, coleção externa e tela final com 40/40 quando comprovado. Render no launcher depois de sair do jogo, via leitura de progresso segura, com registro de recompensas já vistas. Não inserir mídia em CompletionBonus por tentativa cega. O editor b4472 não oferece essa opção, e campos serializados não provam execução.

| Card | Condição proposta | Texto de conclusão sugerido |
|---|---|---|
| The First Step | 3/3 Vessel | Os primeiros passos foram dados. Sua jornada acaba de começar. |
| Face Your Fears | 9/9 Blurryface | Você encontrou sua voz. Agora existe um mundo além das muralhas. |
| Beyond the Walls | 11/11 Trench | As muralhas ficaram para trás. A resistência continua viva. |
| Behind the Colors | 3/3 Scaled and Icy | As cores desaparecem. É hora de voltar ao fogo. |
| The Resistance | 8/8 Clancy | A rebelião chegou ao seu momento decisivo. |
| The Final Stand | 4/4 Breach | A última nota ecoou. Mas o público ainda não foi embora. |
| Six Eras. One Journey. | 40/40 toda a campanha | Seis eras. Quarenta músicas. Uma jornada inesquecível. |

## 8. Launcher — arquitetura de inicialização

Requisito de produto: abrir a campanha correta com um clique na estante ou na Steam, idealmente direto na tela de seleção de músicas da carreira, sem passar por Game Modes. Isso NÃO está implementado nem comprovado. Nenhum argumento nativo `--career` foi confirmado. Um atalho convencional de YARG abre o menu normal. Separar lançamento básico de abertura direta, com status explícito.

### Fluxo alvo
```
Estante do Career Studio / atalho Steam
    → CareerStudio.exe play --campaign <id-do-projeto>
    → verificar projeto + versão + instalação + preset + perfil
    → preparar sessão e backup (somente se precisar alterar visual)
    → aplicar referências de presets visuais do mesmo perfil
    → iniciar YARG instalado
    → selecionar a carreira pelo adaptador suportado
    → jogador usa a campanha e save normal do YARG
    → aguardar saída real do jogo / detectar falha
    → restaurar apenas os campos visuais alterados; ler progresso opcional
```
`play --campaign` é proposta de CLI DO CAREER STUDIO, não do YARG. ID de projeto interno deve mapear para UUID do preset e instalação; aceitar somente IDs conhecidos; argumentos passados ao subprocesso como array, não shell com concatenação.

### Investigar direct launch nesta ordem
1. Inspecionar parser de CLI, inicialização, sistema de telas e carreira no commit alvo. Testar argumentos existentes somente se realmente encontrados no código. O argumento `-persistent-data-path` é citado no upstream para outro fim; não equivale a iniciar uma carreira.
2. Investigar mecanismo oficial de deep link, IPC ou integração de menu, se existir. Não inventar protocolo. Se não existir, registrar proposta/issue upstream de `--career <UUID>` ou mecanismo equivalente, com perfil selecionado e fallback.
3. Sem suporte nativo: MVP inicia YARG e apresenta instruções claras para entrar na campanha. Opcional, após validação, navegação UI por estado/elementos reconhecíveis, com tempo limite e cancelamento; não macro cega de coordenadas/teclas. Considerar resolução, idioma, tempo de boot, dispositivo, lista variável, foco, mudanças de build. Se falhar, deixar o menu normal e indicar caminho. Não declarar abertura direta garantida.
4. Se necessário e se o usuário decidir no futuro, pequena contribuição upstream/fork com argumento de inicialização explícito e testes, preservando a licença. Preferir evitar fork como dependência do MVP. Sem injeção de DLL, patch de memória ou substituição de binário às escondidas.

### Aplicação e rollback de visuais
Investigar arquivo/esquema real de perfis Nightly. Registrar ID do perfil e referências originais de HighwayPreset, ThemePreset etc.; mudar só campos confirmados, com YARG fechado. Validar que presets estão instalados; usar backup com hash e diário de transação, gravação atômica em arquivo temporário no mesmo volume e rename. Evitar rollback integral de profiles.json após o jogo: ele pode ter atualizado outros campos. Restaurar somente campos que o launcher alterou, comparando valor atual com valor aplicado, mantendo mudanças externas/conflitos explícitos. Em crash, recuperar sessão no próximo boot; não sobrescrever quando houver YARG ativo. Bloquear duas sessões com mesmo data path e validar que não está iniciando a Stable errada. Não apagar saves, não copiar a pasta inteira a cada launch. O usuário pode optar por manter visual aplicado, desde que explícito.

### Steam
No MVP, fornecer comando pronto e instruções para adicionar jogo não-Steam manualmente: destino CareerStudio.exe, argumentos `play --campaign <id>`, pasta de trabalho e nome de exibição. Cada projeto vira atalho próprio; não é necessário duplicar YARG.exe. Launcher deve manter processo de sessão enquanto o YARG roda, para facilitar acompanhamento pela Steam; testar tracking, overlay, controller e encerramento, sem garantir. Posteriormente automatizar atalhos, se possível, via formato local verificado (`shortcuts.vdf` e assets de grid, sujeitos a versão), backup, Steam fechada quando necessário, deduplicação, revisão, rollback; selecionar conta local com consentimento. Não modificar biblioteca de jogos comprados. Usar IDs do atalho calculados por implementação validada, não estimados. A Steam não é requisito para jogar. A estante interna é o hub principal.

## 9. Arquitetura proposta (Windows primeiro)

Sugestão: React + TypeScript para UI, Tauri 2 para desktop e ponte local com Rust, SQLite para projetos/index local (ou JSON inicialmente, se simplicidade justificar), ZIP/JSON para exportação. Alternativas Electron ou .NET são válidas se o desenvolvedor demonstrar vantagem prática. Separar código puro de acesso a filesystem; testar em Node/Rust conforme escolha. Sem servidor obrigatório; permitir modo offline. Interface responsiva, dark mode, português inicialmente e i18n preparada, foco e navegação por teclado/controle futura. Priorizar um app instalável/portátil confiável em vez de só web app que não consegue integrar com arquivos locais.

| Módulo | Responsabilidade |
|---|---|
| library | Importação, indexação, normalização para busca, duplicatas, filtros |
| resolver | Identidade do chart, candidatos, proveniência, mapeamentos confirmados |
| career-core | Modelo interno, ordenação, progressão, IDs, validação, round-trip |
| preset-adapter | ZIP, serialização real por versão, assets, detecção de compatibilidade |
| project-store | Metadados de projeto, histórico/revisões, capas, presets associados |
| yarg-integration | Detectar instalação, perfis, dados e capabilities; instalação/export |
| launch-session | CLI própria, bloqueio, backup, aplicação visual, processo, rollback |
| progress-reader | Adaptador read-only opcional, chaves de save e recompensas |
| steam-integration | Atalho e arte opcional; isolamento dos dados Steam |
| ai-provider | Provedores opcionais, esquema estruturado, geração de imagem |
| sharing | Manifesto, export/import seguro, verificação de dependências |
| chart-tracker | Futuro: watchlist, catálogos, atualização incremental |

Modelo interno independente do YARG: Project {id, displayName, category, presetId, targetBuild, librarySnapshotId, tiers[], assets, visualPresetRefs, preferredProfileId, launchOptions, createdAt, updatedAt}; ChartRecord {internalKey, rawMetadata, normalizedSearch, resolvedIdentifiers?, provenance, availability, path?}; Tier {id, name, description, unlock, songs[], visuals?, rewards?}; SongRef {entryId, chartKey, identifierPayload, resolutionState}; Installation {id, exePath, dataPath, channel, build, capabilities}. São propostas, não estruturas oficiais do YARG. Preservar raw JSON e extras do formato real em separado, com round-trip não destrutivo.

## 10. IA opcional — uma única versão do aplicativo

Modo Manual gratuito e local. Modo AI Assisted usa chaves fornecidas pelo usuário. Claude Code ajuda a escrever o programa, não substitui a API dentro do aplicativo. Assinatura ChatGPT/Claude não implica automaticamente saldo de API. Verificar preços, disponibilidade de modelos e limites nos provedores antes de integrar; não assumir que API de Claude gera imagens. Adaptadores independentes: texto (OpenAI/Anthropic/outro, inclusive local futuramente) e imagens (provedor com API específica). Nunca embutir chave do desenvolvedor no app público.

Fluxo: app resolve a biblioteca → envia somente metadados necessários/IDs internos autorizados → IA propõe JSON estruturado com ordem, agrupamentos, narrativa, metas sugeridas e prompts de arte → validador determinístico rejeita IDs inexistentes/duplicatas não intencionais, requisitos inalcançáveis, valores fora do schema → usuário revisa → gerador exporta. IA não deve produzir paths, SQL, comandos ou payload nativo do YARG sem validação. Não enviar áudio, caminhos privados, bindings, dados de perfil ou toda a biblioteca sem consentimento. Prever cancelamento, prévia de custo/quantidade de imagens, limites configuráveis, retries com backoff, cache por prompt/modelo/seed se suportado e histórico. Guardar segredos em credencial segura do SO (ex. Windows Credential Manager), não em repo, log ou pacote. Geração de arte pode ser feita uma vez por campanha, sem custo por música. Possibilidade de selecionar provedores diferentes para texto e imagem. Manual deve permanecer totalmente funcional se API indisponível.

## 11. Compartilhamento e comunidade

- Campaign Only: .preset sem música e assets autorizados. Importar e verificar dependências locais.
- Campaign Pack: manifesto versionado de formato próprio (ex. .careerpack ZIP), preset, capa/hero/logo/highway/recompensas autorizadas, lista de requisitos por identificador, créditos e licença. Não incluir paths absolutos privados, chave API, perfil, save ou arquivos pessoais. Importar em preview, limitar tamanho e travessia de diretório, verificar hashes e versão, não executar código do pacote.
- Standalone com músicas: apenas com autorização de redistribuição para áudio, composição, chart e artes; não prometer direito pelo simples fato de serem gratuitos, e não incorporar arquivos de origem duvidosa. Preferir links autorizados e seleção de charts locais.

YARG é LGPL v3 ou posterior segundo repositório oficial; distribuir ou modificar o motor exige cumprir condições aplicáveis e licenças de dependências. App separado tem decisão de licença própria (MIT/Apache-2.0 são opções a avaliar). Evitar uso de marcas/arte que sugira produto oficial; rever antes de publicar. Não publicar fixtures particulares deste pacote como exemplos públicos sem revisão. Creditar desenvolvedores YARG, charters, criadores de assets. A ferramenta adiciona curadoria, UI e automação; não é uma nova engine musical.

## 12. Chart Tracker (backlog, não pré-requisito)

O usuário quer acompanhar Turnstile, Spiritbox, BMTH e rock brasileiro, com Pro Drums Hard e charts de múltiplas dificuldades. Monitorar novas publicações e atualizações, não somente data de lançamento. Fontes candidatas: Chorus Encore (enchor.us) e RhythmVerse (rhythmverse.co), APIs/termos a confirmar. Watchlist de artistas e músicas, filtro real de instrumento/dificuldade, cache por ID e data, deduplicação e comparação com biblioteca local; apresentar autor, origem, data, disponibilidade e link autorizado. Não depender de Discord nem prometer cobertura total. Não baixar automaticamente áudio ou conteúdo sem permissão. Futuro: monitorar faixas faltantes em projetos e alternativas a Expert-only; reduzir dificuldade automaticamente é outro projeto e requer preservar ritmo, caixa/bumbo, articulações e viradas, não remover notas aleatoriamente. IA não é necessária para o monitoramento.

## 13. Roadmap e critérios de aceitação

**Fase 0 — Discovery / fixtures:** identificar build atual e contratos reais; extrair fixture, gerar relatório de diferenças, validar licenças e criar repo. Não escrever em instalação real. Entregável: testes que leem todos os exemplos, relatório de campos desconhecidos e plano de adaptadores.

**Fase 1 — MVP manual:** importação JSON, biblioteca, editor, export .preset, validadores e assistência para resolver Source manualmente. Aceite: round-trip da fixture com 40 entradas, 7 tiers e IDs/fields intactos; export importável na Nightly em teste manual; nenhum chart inventado; referências incertas sinalizadas. Usuário consegue criar campanha pequena sem IA.

**Fase 2 — Estante e launch básico:** capas, projetos persistentes, botão Jogar, detecção de instalação, CLI própria e registro de sessões. Aceite: abre build selecionada, projeto correto identificado, navegação manual transparente, não muda arquivos reais sem autorização; reiniciar app preserva projetos. Instrução de entrada na carreira como fallback obrigatório.

**Fase 3 — Direct launch e visual por campanha:** prova de conceito baseada em mecanismo real; aplicar e restaurar highway no mesmo perfil. Aceite: abrir campanha correta a partir da estante, 3 lançamentos consecutivos e retomada de save, falha/cancelamento/timeout seguros; sem alteração de calibração/bindings. Se não houver suporte robusto, manter fallback e registrar bloqueio, não marcar fase como concluída.

**Fase 4 — Steam:** atalhos individuais com artes, inicialmente manuais. Aceite: atalho A/B aciona IDs diferentes e o launcher correto; nenhuma duplicação do exe; testar Steam aberta/fechada e rollback antes de automatizar.

**Fase 5 — IA e compartilhamento:** planejamento assistido e artes, API opcional, pacotes sem mídia não autorizada; revisão humana. Aceite: mesmo projeto criado manualmente e por IA, payload validado; sem rede manual; chaves fora de export e logs; import de pacote malicioso rejeitado.

**Fase 6 — Extras:** leitura de progresso e recompensas, Legacy templates, Chart Tracker, integração upstream e melhorias de aparência. Priorizar segundo feedback da comunidade, não bloquear MVP.

### Matriz mínima de regressão
| Teste | Resultado esperado |
|---|---|
| Import songs.json | 641 entradas; 609 pares distintos por casefold; nenhuma Source inventada |
| Chart duplicado Navigating | Escolha explícita; 1 entrada por faixa no piloto |
| Trench antes/depois | 11 fontes mudam de 3rs para customs; demais IDs e faixas intactos |
| Shy Away antes/depois | 1 origem corrigida; resto intacto |
| Fairly Local | 3rs preservado, não aplicar customs globalmente |
| Stressed Out | ShortName 1020145 preservado como string |
| ZIP round-trip | preset.json e background.png preservados; JSON sem perda de campos |
| Edição visual/narrativa | Não alterar IDs, ordem, dificuldade, score ou critérios sem pedido |
| Preset ausente/malformado | Erro claro, nenhuma escrita no YARG |
| Progressão do piloto | 0/10/46/90/102/134/150; 200 estrelas nominais |
| Backup e crash | Recuperar sessão e restaurar apenas alterações próprias; conflitos visíveis |
| Perfil Bateria vs Bateria+Controle | Não misturar saves; validar composição ativa |
| Direct launch indisponível | Abrir menu normal e mostrar caminho; sem afirmar sucesso |
| Steam A/B | Encaminhar ID do projeto correto; app funciona sem Steam |
| IA indisponível | Manual utilizável, nenhum dado perdido |
| ZIP traversal / shell injection / segredos | Rejeitar, não executar, não vazar dados |

## 14. Referências e pontos ainda abertos

Fontes primárias para verificar a build/formatos antes de programar: https://github.com/YARC-Official/YARG (código e licença); https://github.com/YARC-Official/YARG-BleedingEdge/releases (Nightly); https://github.com/YARC-Official/YARG.Core (parser/engine); https://github.com/YARC-Official/YARC-Launcher (launcher oficial); https://github.com/YARC-Official/YARG/releases (custom highways, perfis e outros recursos); https://github.com/YARC-Official/OpenSource (catálogo de sources); https://github.com/YARC-Official/YARG/blob/master/Assets/Script/Song/SongSources.cs (referência de Source, master não garante a mesma implementação de b4472); https://github.com/YARC-Official/YARG/issues/1119 (persistent data path, não carreira); https://yarg.in/content (conteúdo oficial e personalizações); https://github.com/YARC-Official/legal-articles/blob/master/licensing.md (licenciamento musical); https://developers.openai.com/api/docs/guides/image-generation e https://developers.openai.com/api/docs/guides/structured-outputs (candidatos à integração, revisar documentação atual); https://docs.anthropic.com/ (API de texto, revisar documentação atual).

Pontos em aberto: caminho real para instalação de presets por versão; mecanismo de export enriquecido/scan dos formatos locais; interpretação de chartsAvailable; formato exportado da highway; schema de perfis Nightly atual; semântica de setlists, recompensas e venue; acesso seguro ao banco de saves; argumentos de abertura direta; automação de atalhos Steam. Estes são itens de investigação, não promessas. Os arquivos reais fornecidos e a confirmação do usuário são a referência de comportamento validado.
