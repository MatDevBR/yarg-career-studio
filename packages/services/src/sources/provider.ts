/**
 * Contrato comum dos provedores de charts e os erros tipados que a UI mostra.
 *
 * Um provedor só BUSCA e descreve onde baixar; ranking e "já tenho" ficam no core
 * (`@ycs/core` sources), e download/instalação ficam em serviços próprios (etapa 3).
 */
import { tx, type ChartProviderId, type EncorePage } from '@ycs/core';

/** fetch mínimo usado pelos provedores (injetável nos testes). */
export type PostFetch = (
  url: string,
  init: { method: 'POST'; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<Response>;

export interface ProviderSearchOptions {
  page?: number;
  perPage?: number;
  signal?: AbortSignal;
  /** Ignora o cache (botão "buscar de novo"). A resposta nova continua sendo guardada. */
  fresh?: boolean;
}

export interface ChartProvider {
  readonly id: ChartProviderId;
  readonly label: string;
  /** Busca por texto livre (título + artista). */
  search(text: string, opts?: ProviderSearchOptions): Promise<EncorePage>;
  /** Busca exata pelos hashes de uma chart (referências de campanhas compartilhadas). */
  findByHash(hashes: { md5?: string[]; chartHash?: string[] }, opts?: Omit<ProviderSearchOptions, 'page' | 'perPage'>): Promise<EncorePage>;
}

export type ChartSourceErrorKind =
  /** 429: limite de requisições do serviço; o provedor fica pausado. */
  | 'rate'
  /** 503 repetido: servidor ocupado mesmo depois de esperar. */
  | 'busy'
  /** 504: a busca é pesada demais; mudar os termos, não repetir. */
  | 'too-broad'
  /** 400: o serviço recusou a requisição. */
  | 'bad-request'
  | 'network'
  | 'timeout'
  | 'cancelled'
  /** Resposta em formato inesperado ou outro HTTP de erro. */
  | 'response';

export class ChartSourceError extends Error {
  constructor(
    readonly kind: ChartSourceErrorKind,
    message: string,
    /** Quando faz sentido tentar de novo (ms desde a época), se o serviço informou. */
    readonly retryAt: number | null = null,
  ) {
    super(message);
    this.name = 'ChartSourceError';
  }
}

export const cancelledError = () => new ChartSourceError('cancelled', tx('Busca cancelada.', 'Search cancelled.'));

export function isAbort(e: unknown): boolean {
  const name = (e as { name?: string } | null)?.name;
  return name === 'AbortError' || name === 'TimeoutError';
}
