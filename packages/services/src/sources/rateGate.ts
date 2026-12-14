/**
 * Porta de limites de um provedor: fila FIFO com concorrência máxima, orçamento de requisições numa
 * janela deslizante e pausa até um instante (429 / 503 com backoff).
 *
 * Os padrões ficam abaixo do limite documentado do Encore v1 (50 requisições / 30 s por IP,
 * até 2 buscas simultâneas e a busca avançada sozinha): 1 de cada vez e 40 por janela.
 */
import { cancelledError } from './provider.ts';

export interface RateGateOptions {
  maxConcurrent?: number;
  maxRequests?: number;
  windowMs?: number;
}

interface Waiter {
  resolve: () => void;
  reject: (e: unknown) => void;
  signal: AbortSignal | undefined;
  onAbort: () => void;
}

export class RateGate {
  private readonly maxConcurrent: number;
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private active = 0;
  private stamps: number[] = [];
  private pausedUntil = 0;
  private queue: Waiter[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(opts: RateGateOptions = {}) {
    this.maxConcurrent = Math.max(1, opts.maxConcurrent ?? 1);
    this.maxRequests = Math.max(1, opts.maxRequests ?? 40);
    this.windowMs = Math.max(1, opts.windowMs ?? 30_000);
  }

  /** Nenhuma requisição nova começa antes de `until` (ms desde a época). Só estende a pausa. */
  pauseUntil(until: number): void {
    if (until > this.pausedUntil) this.pausedUntil = until;
    this.reschedule();
  }

  /** Instante até o qual o provedor está pausado, ou null. */
  pausedTill(): number | null {
    return this.pausedUntil > Date.now() ? this.pausedUntil : null;
  }

  get pending(): number {
    return this.queue.length;
  }

  /** Executa `fn` quando houver vaga e orçamento. Cada chamada conta como uma requisição. */
  async run<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    await this.acquire(signal);
    try {
      return await fn();
    } finally {
      this.active--;
      this.pump();
    }
  }

  private acquire(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return Promise.reject(cancelledError());
    return new Promise<void>((resolve, reject) => {
      const w: Waiter = {
        resolve,
        reject,
        signal,
        onAbort: () => {
          const i = this.queue.indexOf(w);
          if (i >= 0) this.queue.splice(i, 1);
          reject(cancelledError());
          this.pump();
        },
      };
      signal?.addEventListener('abort', w.onAbort, { once: true });
      this.queue.push(w);
      this.pump();
    });
  }

  /** Quanto falta (ms) para a próxima requisição poder começar. */
  private delay(now: number): number {
    while (this.stamps.length && this.stamps[0]! <= now - this.windowMs) this.stamps.shift();
    if (this.pausedUntil > now) return this.pausedUntil - now;
    if (this.stamps.length >= this.maxRequests) return this.stamps[0]! + this.windowMs - now;
    return 0;
  }

  private pump(): void {
    while (this.queue.length && this.active < this.maxConcurrent) {
      const now = Date.now();
      if (this.delay(now) > 0) break;
      const w = this.queue.shift()!;
      w.signal?.removeEventListener('abort', w.onAbort);
      this.active++;
      this.stamps.push(now);
      w.resolve();
    }
    this.reschedule();
  }

  private reschedule(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (!this.queue.length || this.active >= this.maxConcurrent) return;
    const wait = this.delay(Date.now());
    if (wait > 0) {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.pump();
      }, wait);
    }
  }
}
