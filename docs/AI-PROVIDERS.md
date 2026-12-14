# Provedores de IA: contratos verificados

**Verificado em 11/12/2026** nos tipos (`.d.ts`) dos SDKs oficiais instalados no projeto. Só o que está aqui é usado no código. Antes de mudar a versão de um SDK, confira de novo.

| SDK | Versão | Uso |
|---|---|---|
| `@anthropic-ai/sdk` | 1.20.0 | texto (Claude) |
| `openai` | 7.73.0 | texto e imagem |
| `@google/genai` | 3.9.0 | texto e imagem (Gemini) |

Os SDKs rodam **só no processo main** do Electron, nunca no renderer.

## Anthropic (Claude)

- **Saída estruturada**: `messages.create/stream({ output_config: { format: { type: 'json_schema', schema } } })` (`JSONOutputFormat`, `OutputConfig.effort`). A resposta vem num bloco `text` com o JSON.
- **Pesquisa web**: ferramenta de servidor `{ type: 'web_search_20260209', name: 'web_search', max_uses }` (`WebSearchTool20260209`).
  - Resultados vêm em `web_search_tool_result` → `web_search_result { url, title }`.
  - As citações nos blocos `text` têm o formato `citations[] { type: 'web_search_result_location', url, title }`.
  - A contagem de buscas fica em `usage.server_tool_use.web_search_requests`.
  - `stop_reason: 'pause_turn'` indica que o loop do servidor pausou. Para continuar, reenvie a conversa com a resposta, sem nova mensagem do usuário.
- **Recusa**: `stop_reason: 'refusal'`. Fallback no servidor via `client.beta.messages` com `betas: ['server-side-fallback-2026-07-01']` e `fallbacks: 'default'` (`BetaFallbacksParam = Array | 'default'`). Ativo para Opus 5.5 e Sonnet 5.5.
- **Modelos**: a lista vem de `client.models.list()`. Padrão `claude-opus-5-5`.
- **Preços** (USD por milhão de tokens, cache da documentação de 03/11/2026):

  | Modelo | Entrada | Saída |
  |---|---|---|
  | Opus 5.5 | 4 | 20 |
  | Sonnet 5.5 | 2 | 10 |
  | Haiku 5.5 | 0,10 | 0,50 |

  O preço da busca web não foi verificado; o usuário informa.
- **Thinking**: no Opus 5.5 não pode ser desligado (`disabled` dá 400). Omitimos `thinking` e controlamos com `output_config.effort`. Não usar `temperature`.

## OpenAI

- **Saída estruturada** (Responses API): `responses.create({ instructions, input, text: { format: { type: 'json_schema', name, schema, strict: true } }, max_output_tokens })`.
  - O texto está em `response.output_text`.
  - Resposta incompleta: `status`/`incomplete_details`.
- **Pesquisa web**: ferramenta `{ type: 'web_search' }` (`WebSearchTool`). As fontes vêm nas anotações `url_citation { url, title }` do conteúdo de saída, e cada busca aparece como item `web_search_call` em `output`.
- **Imagens**: `images.generate({ model, prompt, size, n, output_format: 'png' })`. Os modelos GPT Image sempre devolvem `data[].b64_json`.
  - Tamanhos padrão: `1024x1024`, `1536x1024` e `1024x1536`.
  - O `gpt-image-2` aceita outros tamanhos até `3840x2160`, mas os limites de pixel e de borda **não estão documentados no tipo**. Usamos `1536x1024` como padrão seguro, configurável.
- **Modelos**: a lista vem de `client.models.list()`. Os nomes de texto e de imagem mudam com frequência, então **o usuário escolhe na lista da própria conta**. Não fixamos nomes de modelo de texto.
- **Preços**: não verificados. O usuário informa nas Configurações para a prévia de custo em dólares; sem isso, a prévia mostra só tokens e quantidade de imagens.

## Google (Gemini)

- **Saída estruturada**: `models.generateContent({ model, contents, config: { systemInstruction, responseMimeType: 'application/json', responseJsonSchema, maxOutputTokens, abortSignal } })`.
  - O texto está em `response.text`.
  - O uso está em `usageMetadata.promptTokenCount`/`candidatesTokenCount`.
- **Pesquisa web**: `config.tools: [{ googleSearch: {} }]`. As fontes vêm em `candidates[0].groundingMetadata.groundingChunks[].web { uri, title }`.
- **Imagens**: `generateContent` com um modelo de imagem, `config.responseModalities: ['IMAGE']` e `imageConfig.aspectRatio: '16:9'`. A imagem vem em `parts[].inlineData { data, mimeType }`.
- **Modelos**: a lista vem de `models.list()` (pager de `Model { name, supportedActions }`). O usuário escolhe.
- **Preços**: não verificados (como na OpenAI).

## Regras do app sobre os provedores

- Pesquisa e estruturação são **chamadas separadas**: (1) texto livre com fontes; (2) JSON Schema sem ferramentas. Assim não dependemos de cada provedor combinar busca com saída estruturada.
- **URLs das fontes vêm só dos metadados de busca do provedor**, nunca do texto gerado pelo modelo. Na estruturação, o modelo só referencia fontes por id (`S1…Sn`); ids desconhecidos são descartados.
- Os JSON Schemas usam só o subconjunto comum aos três: `type`, `properties`, `required` (todos), `additionalProperties: false`, `items` e `enum`. Limites de tamanho e quantidade são conferidos pelo validador do app.
