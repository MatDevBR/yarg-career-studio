# Buscar charts que faltam (Fontes de charts)

Quando uma campanha precisa de músicas que você não tem, o Career Studio pode procurá-las no
[Chorus Encore](https://www.enchor.us) e instalar as que você escolher na sua pasta de músicas.
É um recurso **opcional e desligado por padrão**: sem ativá-lo, o app não usa a internet para isso.

O que funciona hoje e como foi verificado está abaixo. O que **não** foi confirmado está em
[Limitações](#limitações-e-o-que-não-foi-confirmado).

## Como usar

1. **Configurações › Fontes de charts:** marque **Buscar e instalar charts que faltam**, leia o
   aviso e escolha a **pasta onde instalar**. O ideal é uma das pastas de músicas do YARG, que o
   app lista para você.
2. Numa **Carreira de jogo** ou na **Revisão** de uma campanha, as músicas ausentes ganham o botão
   **Buscar**. O botão **Completar campanha (N)** busca todas de uma vez.
3. Revise os resultados e clique em **Instalar**, numa música, ou em **Instalar selecionadas**, no
   lote. Nada é baixado sem esse clique.
4. A campanha **já pode ser exportada**. As músicas recém-instaladas geram só um aviso ("ainda não
   vista pelo YARG"), porque a identidade delas é lida do próprio arquivo baixado, com as regras do
   YARG.
5. Antes de jogar, abra o YARG e **atualize as músicas** para ele enxergar os arquivos novos.
6. Opcional: faça o Export Songs de novo **salvando por cima do `songs.json` acompanhado** (o
   caminho aparece na Biblioteca). O app recarrega sozinho, e o aviso some. Até lá, a música aparece
   como **"instalada, aguardando o YARG"**.

Com a busca desligada e músicas faltando, o app mostra o atalho **"Baixar as N que faltam…"**. Ele
só leva às Configurações: ligar a busca continua exigindo a sua confirmação.

## De onde vêm as charts

**Chorus Encore, pela API pública e oficial v1.**
- **Endereço:** `https://api.enchor.us/v1/search` e `/v1/search/advanced`, sem chave, com
  `"source": "api"` em cada busca, como pede a documentação do Encore.
- **Identificação:** o app se apresenta como `YARG-Career-Studio/<versão>`. Não finge ser um
  navegador.
- **Downloads:** só de `https://files.enchor.us/<md5>.sng` ou `<md5>_novideo.sng`. Qualquer outro
  endereço é recusado, e redirecionamentos não são seguidos.
- **Limites:** o app fica abaixo do limite do serviço, que é de 50 requisições a cada 30 s.
  - Faz no máximo **40 buscas a cada 30 s**, uma de cada vez.
  - Em "servidor ocupado" (503), espera o tempo que o Encore indicar.
  - Em "limite atingido" (429), pausa as buscas.
  - Uma campanha de 80 músicas leva de um a dois minutos para ser buscada.
- **Cache:** as buscas ficam guardadas por 24 h, e o cache pode ser limpo nas configurações.

**RhythmVerse: só um link.** O botão "Buscar no RhythmVerse" abre o site no navegador e copia
"Artista - Título" para você colar. O app não busca nem baixa nada de lá automaticamente:
- o RhythmVerse ainda não tem API pública (o próprio site diz que ela virá, com tokens);
- o `robots.txt` dele bloqueia acesso automatizado;
- os arquivos ficam em serviços de terceiros (Google Drive, Mediafire…).

Contornar isso exigiria fingir ser um navegador ou raspar páginas, e o projeto não faz isso.

## Como o app escolhe o resultado

Cada resultado recebe uma **confiança** com os motivos (título, artista, álbum, versão ao vivo ou
cover, instrumentos):
- **Alta:** título e artista batem e a chart tem o instrumento da carreira. Só estas vêm marcadas
  no lote.
- **Média:** precisa da sua confirmação.
- **Baixa:** fica escondida atrás de "mostrar mais".

**Filtro de instrumento:** uma chart sem a parte do instrumento escolhido nunca é sugerida. Para
Pro Drums, é exigida bateria de 4 peças com pratos.

**Já tenho:** o app marca resultados que você já tem na biblioteca ou que já instalou. Também
avisa quando você tem outra versão da mesma música.

**Origem:**
- Quando o Encore informa que uma chart veio de um jogo (por exemplo, "versão do jogo · Guitar
  Hero III"), isso aparece no resultado.
- Essa origem serve só de aviso: versões tiradas de jogos **nunca sobem na lista** nem ganham
  destaque.
- Não é possível confirmar se essas cópias foram autorizadas, e o app avisa isso.

## Instalação segura

- **Validação:** o arquivo é baixado com um nome temporário e conferido antes de receber o nome
  final. O app confere o tamanho, a estrutura do `.sng` (como o YARG lê em `SngFile.cs`) e a
  presença de notas e áudio.
- **Nunca sobrescreve:** se o mesmo conteúdo já existe, informa "já instalada". Se existe outro
  arquivo com o mesmo nome, cria `(2)`, `(3)`…
- **Pasta por campanha:** ligada por padrão. As charts de cada jogo ou campanha vão para uma
  subpasta com o nome dele, como `Songs\Rock Band 3\`. Uma chart que você já tem em outra pasta não
  é baixada de novo.
- **Pastas protegidas:** o app recusa as pastas de dados do YARG (perfis, saves, `custom/careers`).
- **Desfazer:** cada instalação fica registrada no histórico do app (`sources/installs.json`, na
  pasta de dados). O botão **Desfazer** só apaga o arquivo se ele ainda for exatamente o que o app
  instalou, conferido por hash.
- **Fila de downloads:** um download por vez, com progresso, cancelar e tentar de novo. Quedas de
  rede são repetidas sozinhas até 2 vezes. Cancelar ou falhar não deixa arquivo parcial.

## Compartilhar campanhas: arquivo de dicas

Ao exportar uma campanha, o app pode gravar ao lado do `.preset` um arquivo
`<nome>.chart-sources.json` com **dicas** de quais charts você usou. Ele fica de fora do `.preset`
porque o YARG lê todos os `.json` da pasta de carreiras.

```json
{
  "format": "ycs-chart-sources",
  "version": 1,
  "presetId": "<Id da campanha>",
  "songs": [
    { "entryId": "<Id da música na campanha>", "provider": "encore", "chartId": 123456,
      "md5": "<md5 do Encore>", "chartHash": "<hash de 44 caracteres>",
      "title": "Ruby", "artist": "Kaiser Chiefs", "charter": "Fulano" }
  ]
}
```

- **O que entra:** só charts **instaladas pelo app**, porque o `md5` do Encore não é o MD5 do
  arquivo e não dá para descobri-lo a partir de uma chart instalada à mão.
- **O que não entra:** caminhos, nomes de pasta, dados pessoais e arquivos.
- **Quem recebe:** envie os dois arquivos juntos. Ao importar o `.preset`, as dicas são carregadas
  sozinhas, e também dá para carregá-las na Revisão.
- **Na busca:** o app tenta primeiro a **mesma chart** (por hash) e mostra "Mesma chart da
  campanha". Se o charter atualizou a chart, mostra "atualizada". Se ela sumiu do Encore, mostra
  "Chart indicada sumiu".
- **Validade:** uma dica vale enquanto a música da campanha não muda. Trocar a música descarta a
  dica.

## Direitos

- O Career Studio é um **cliente opcional da API pública do Chorus Encore**, feito para charts da
  comunidade. Ele **não hospeda, não espelha e não redistribui** charts: mostra resultados do Encore
  e baixa do servidor oficial do Encore só o que você escolher.
- Versões tiradas de jogos comerciais são apenas sinalizadas, nunca promovidas. O projeto não apoia
  a pirataria de conteúdo de jogos.
- As charts são enviadas pela comunidade, e muitas incluem o áudio de músicas protegidas. Baixar e
  usar é escolha e responsabilidade de quem usa, como em qualquer cliente do Encore.
- Nenhuma chart, música ou arte vai junto com o app ou com as campanhas exportadas.

## Limitações e o que não foi confirmado

- **Teste no jogo (13/12/2026):** o usuário criou 3 campanhas e as 3 funcionaram no YARG. Não foi
  registrado quais recursos cada campanha usou. O formato `.sng` também foi verificado no código do
  YARG.
- **Nome da opção no YARG:** o nome exato da opção de atualizar músicas na b4472 não foi
  confirmado. A tela diz apenas "atualize as músicas no YARG".
- **Busca por hash:** a busca das campanhas compartilhadas foi testada só com o Encore simulado.
  Os parâmetros (`hash`, `chartHash`) seguem a documentação oficial.
- **Origem da chart:** os campos de origem (`icon`, `packName`) não são documentados pelo Encore.
  Se mudarem, a origem deixa de aparecer, e nada mais quebra.
- **Fila de downloads:** a fila fica na memória. Fechar o app cancela os downloads em andamento.
- **Charts antigas:** o `chartHash` só é guardado a partir desta versão. Charts instaladas antes
  geram dicas só com `md5`.
- **RhythmVerse:** a busca no RhythmVerse não abre com o termo preenchido, porque não foi
  encontrado um parâmetro de URL para isso.

Detalhes de implementação e testes: [REPORT-0.5-chart-sources.md](REPORT-0.5-chart-sources.md).
