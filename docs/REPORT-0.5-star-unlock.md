# Relatório: Carreiras de jogos com desbloqueio por estrelas

## Pedido

"Ao criar campanhas de Guitar Hero, a progressão deveria ser igual à do Rock Band: precisar de
determinadas estrelas para liberar o próximo capítulo."

**Decisões tomadas:**
- é uma opção na tela, com **Por estrelas** como padrão;
- a regra é **3 estrelas por música exigida**, cumulativa, como nos templates por estrelas (Beatles,
  LEGO).

Observação: no catálogo, Rock Band 1–4 também liberam por músicas, porque a fonte usada diz que o
Rock Band 1 exige concluir as músicas do tier. A opção vale para todas as carreiras por músicas, GH
ou RB.

## O que mudou

**Núcleo** ([build.ts](../packages/core/src/catalog/build.ts)):
- `PlanInput.unlock?: 'game' | 'stars'`. Omitido = como no template; o CLI e os chamadores antigos
  não mudam.
- O requisito continua calculado em conclusões, como no jogo, inclusive a redução quando faltam
  músicas. Depois é multiplicado por `STARS_PER_REQUIRED_SONG = 3` e vira `StarCount` com
  "Junte N estrelas.". Exemplos:
  - "4 de 5" → 12 estrelas;
  - "todas" de um tier de 6 → 18;
  - `all-main` → 3 × músicas principais.
- A DLC "depois da carreira" usa a regra de estrelas já existente: 3 × músicas principais.
- Só converte quando há requisito a converter. No Green Day todos os capítulos começam liberados, e
  nada muda.
- Carreiras que já são por estrelas ignoram a opção.
- O plano informa `unlockMode`, e as adaptações ganham a linha "Desbloqueio por estrelas…".

**Serviço:**
- `GameCareerInput.unlock` é validado; um valor desconhecido gera erro.
- `PlanPreviewDTO.unlockMode`.

**Tela** ([GameDetail.tsx](../apps/desktop/src/renderer/src/screens/GameDetail.tsx)):
- O bloco "Desbloqueio dos capítulos" fica dentro de "3. Modo de criação", com "Por estrelas"
  (padrão) e "Como no jogo (por músicas)".
- A lista de carreiras diz "no jogo: libera por músicas concluídas".

## Testes

**Core:**
- GH3 completo por estrelas: 0, 15, 33, 48, 63, 81, 96, 111, bônus 0, TTFAF 126, todos
  `StarCount`, alcançável e sem erro no validador;
- "4 de 5" = 12 e o tier seguinte = 30. Com duas ausentes, 4 → 3 = 9;
- Beatles com `stars` igual ao de hoje; GH sem o campo continua com `CompletionCount`; Green Day sem
  conversão nem aviso;
- DLC depois da carreira num GH3 convertido: `StarCount` 126;
- o teste de "remover músicas ao acaso" de todos os templates alterna as duas regras.

**Serviço:** o preview mostra "Junte N estrelas"; criar e exportar o `.preset` dá `StarCount` em
todos os tiers principais; um valor inválido é recusado.

**Resultados:**
- `npx vitest run`: 489 passam;
- `YCS_NO_FIXTURES=1`: 360 passam;
- typecheck limpo;
- `catalog:check` 21/21;
- `app:build` ok.

**Captura** (dados isolados): o GH3 mostra o bloco novo, e o preview mostra "Junte 3/6/9/12
estrelas." e a linha de adaptação.

## Limitações

- **Teste humano (13/12/2026):** o usuário criou 3 campanhas e as 3 funcionaram no YARG. Não foi registrado quais recursos cada campanha usou. `StarCount` é o tipo já usado na campanha-piloto.
- O valor 3 é fixo. A especificação sugere permitir 3 ou 4 no futuro.

## Como reproduzir

1. Carreiras de jogos → Guitar Hero III → "3. Modo de criação".
2. Em "Desbloqueio dos capítulos", deixe **Por estrelas**.
3. Confira a coluna "Desbloqueio no YARG" do preview.
4. Troque para "Como no jogo" e veja os textos "Conclua N músicas de …".
