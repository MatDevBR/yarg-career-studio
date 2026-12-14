/**
 * Estimativa de custo antes de cada execução. É uma ESTIMATIVA: tokens aproximados por caracteres e
 * preços de uma tabela datada. Preço desconhecido → custo em dólar desconhecido (nunca inventado).
 */

export interface ModelPrice {
  /** USD por milhão de tokens de entrada. */
  inputPerMTok?: number;
  /** USD por milhão de tokens de saída. */
  outputPerMTok?: number;
  /** USD por imagem gerada. */
  perImage?: number;
  /** USD por busca web. */
  perWebSearch?: number;
}

export interface PriceEntry extends ModelPrice {
  provider: 'anthropic' | 'openai' | 'gemini';
  model: string;
  /** De onde veio o preço e quando foi conferido. */
  source: string;
  userDefined: boolean;
}

/** Só preços verificados (docs/AI-PROVIDERS.md). O resto o usuário informa. */
export const BUILTIN_PRICES: readonly PriceEntry[] = [
  { provider: 'anthropic', model: 'claude-opus-5-5', inputPerMTok: 4, outputPerMTok: 20, source: 'Anthropic docs · 2026-11-03', userDefined: false },
  { provider: 'anthropic', model: 'claude-sonnet-5-5', inputPerMTok: 2, outputPerMTok: 10, source: 'Anthropic docs · 2026-11-03', userDefined: false },
  { provider: 'anthropic', model: 'claude-haiku-5-5', inputPerMTok: 0.1, outputPerMTok: 0.5, source: 'Anthropic docs · 2026-11-03', userDefined: false },
];

/** ~4 caracteres por token: aproximação grosseira, suficiente para ordem de grandeza. */
export function approxTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export interface TextCall {
  model: string;
  inputText: string;
  /** Teto razoável de saída esperado (inclui raciocínio). */
  expectedOutputTokens: number;
  webSearches?: number;
}

export interface ImageCall {
  model: string;
  count: number;
}

export interface CostEstimate {
  inputTokens: number;
  outputTokens: number;
  webSearches: number;
  images: number;
  /** null quando algum preço necessário é desconhecido. */
  usd: number | null;
  /** Modelos ou itens sem preço conhecido. */
  missingPrices: string[];
}

export function findPrice(prices: readonly PriceEntry[], model: string): PriceEntry | undefined {
  // Preço do usuário tem prioridade sobre o embutido.
  return prices.find((p) => p.model === model && p.userDefined) ?? prices.find((p) => p.model === model);
}

export function estimateCost(calls: { text?: readonly TextCall[]; images?: readonly ImageCall[] }, prices: readonly PriceEntry[]): CostEstimate {
  let usd = 0;
  let known = true;
  const missing = new Set<string>();
  const est: CostEstimate = { inputTokens: 0, outputTokens: 0, webSearches: 0, images: 0, usd: null, missingPrices: [] };
  for (const c of calls.text ?? []) {
    const inTok = approxTokens(c.inputText);
    est.inputTokens += inTok;
    est.outputTokens += c.expectedOutputTokens;
    const p = findPrice(prices, c.model);
    if (p?.inputPerMTok !== undefined && p.outputPerMTok !== undefined) {
      usd += (inTok * p.inputPerMTok + c.expectedOutputTokens * p.outputPerMTok) / 1e6;
    } else {
      known = false;
      missing.add(c.model);
    }
    if (c.webSearches) {
      est.webSearches += c.webSearches;
      if (p?.perWebSearch !== undefined) usd += c.webSearches * p.perWebSearch;
      else {
        known = false;
        missing.add(`${c.model} (busca web)`);
      }
    }
  }
  for (const c of calls.images ?? []) {
    est.images += c.count;
    const p = findPrice(prices, c.model);
    if (p?.perImage !== undefined) usd += c.count * p.perImage;
    else {
      known = false;
      missing.add(`${c.model} (imagem)`);
    }
  }
  est.usd = known ? Math.round(usd * 10000) / 10000 : null;
  est.missingPrices = [...missing];
  return est;
}

/** Custo real a partir do uso informado pelo provedor (mesma tabela). */
export function actualCost(model: string, usage: { inputTokens: number; outputTokens: number; webSearches?: number; images?: number }, prices: readonly PriceEntry[]): number | null {
  const p = findPrice(prices, model);
  let usd = 0;
  if (usage.inputTokens || usage.outputTokens) {
    if (p?.inputPerMTok === undefined || p.outputPerMTok === undefined) return null;
    usd += (usage.inputTokens * p.inputPerMTok + usage.outputTokens * p.outputPerMTok) / 1e6;
  }
  if (usage.webSearches) {
    if (p?.perWebSearch === undefined) return null;
    usd += usage.webSearches * p.perWebSearch;
  }
  if (usage.images) {
    if (p?.perImage === undefined) return null;
    usd += usage.images * p.perImage;
  }
  return Math.round(usd * 10000) / 10000;
}
