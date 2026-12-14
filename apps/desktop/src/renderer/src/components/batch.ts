/**
 * Regras da revisão em lote ("Completar campanha"), sem React para poder testar.
 * Nada é instalado sozinho: só a melhor de confiança alta vem marcada, e nunca uma chart que já está
 * na biblioteca ou já foi instalada.
 */
import type { ChartResultDTO, ChartSearchDTO } from '@ycs/services';

export type BatchOutcome =
  /** Melhor sugestão de confiança alta: vem marcada. */
  | 'pick'
  /** Há resultados, mas o usuário precisa escolher (confiança média/baixa ou empate). */
  | 'choose'
  /** A melhor sugestão já está na biblioteca ou já foi instalada. */
  | 'owned'
  /** Nenhum resultado com o instrumento. */
  | 'none';

const HAVE = new Set(['installed', 'same-chart']);

export function isOwned(r: ChartResultDTO): boolean {
  return !!r.owned && HAVE.has(r.owned);
}

export function batchOutcome(r: ChartSearchDTO): BatchOutcome {
  if (r.results.length === 0) return 'none';
  const top = r.results[0]!;
  if (isOwned(top)) return 'owned';
  return r.results.some((x) => x.preselected && !isOwned(x)) ? 'pick' : 'choose';
}

/** chartId marcado por padrão, ou null. */
export function batchPick(r: ChartSearchDTO): number | null {
  if (batchOutcome(r) !== 'pick') return null;
  return r.results.find((x) => x.preselected && !isOwned(x))?.chartId ?? null;
}

/** Erros que param o lote inteiro (o serviço pediu para esperar ou a rede caiu). */
export function stopsBatch(code: unknown): boolean {
  return code === 'rate' || code === 'busy' || code === 'network';
}
