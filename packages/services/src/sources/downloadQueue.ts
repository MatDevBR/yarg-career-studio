/**
 * Fila de downloads/instalações: concorrência 1 (no máximo 2), progresso, cancelar e tentar de novo.
 * Só quedas de rede e "parou de receber dados" são repetidas sozinhas (até 2 vezes, com espera crescente);
 * os demais erros esperam o usuário.
 */
import { randomBytes } from 'node:crypto';
import type { RemoteChart } from '@ycs/core';
import { InstallError, type ChartInstaller, type InstallErrorKind, type InstallRecord } from './installer.ts';

export type JobState = 'queued' | 'downloading' | 'done' | 'already' | 'failed' | 'cancelled';

export interface DownloadJob {
  id: string;
  chart: RemoteChart;
  destDir: string;
  /** Subpasta da campanha dentro do destino (criada na instalação), ou null. */
  subDir: string | null;
  noVideo: boolean;
  state: JobState;
  received: number;
  total: number | null;
  attempts: number;
  error: { kind: InstallErrorKind; message: string } | null;
  /** Caminho final (instalada ou já existente). */
  path: string | null;
  record: InstallRecord | null;
}

export interface DownloadQueueOptions {
  concurrency?: number;
  retries?: number;
  retryDelayMs?: number;
  /** Chamado a cada mudança (progresso limitado a ~4 vezes por segundo por tarefa). */
  onChange?: (jobs: DownloadJob[]) => void;
  progressIntervalMs?: number;
}

const ACTIVE: JobState[] = ['queued', 'downloading'];
const RETRYABLE: InstallErrorKind[] = ['network', 'timeout'];

export class DownloadQueue {
  private readonly jobs: DownloadJob[] = [];
  private readonly controllers = new Map<string, AbortController>();
  private readonly concurrency: number;
  private readonly retries: number;
  private readonly retryDelayMs: number;
  private readonly progressMs: number;
  private running = 0;
  private idleWaiters: (() => void)[] = [];

  constructor(
    private readonly installer: ChartInstaller,
    private readonly opts: DownloadQueueOptions = {},
  ) {
    this.concurrency = Math.min(2, Math.max(1, opts.concurrency ?? 1));
    this.retries = Math.max(0, opts.retries ?? 2);
    this.retryDelayMs = opts.retryDelayMs ?? 2000;
    this.progressMs = opts.progressIntervalMs ?? 250;
  }

  list(): DownloadJob[] {
    return this.jobs.map((j) => ({ ...j, error: j.error ? { ...j.error } : null }));
  }

  get activeCount(): number {
    return this.jobs.filter((j) => ACTIVE.includes(j.state)).length;
  }

  /** Enfileira; a mesma chart já na fila (mesmo destino) não entra duas vezes. */
  add(chart: RemoteChart, destDir: string, o: { noVideo?: boolean; subDir?: string | null } = {}): string {
    const subDir = o.subDir || null;
    const dup = this.jobs.find((j) => ACTIVE.includes(j.state) && j.chart.provider === chart.provider && j.chart.chartId === chart.chartId && j.destDir === destDir && j.subDir === subDir);
    if (dup) return dup.id;
    const job: DownloadJob = { id: randomBytes(6).toString('hex'), chart, destDir, subDir, noVideo: !!o.noVideo, state: 'queued', received: 0, total: null, attempts: 0, error: null, path: null, record: null };
    this.jobs.push(job);
    this.emit();
    this.pump();
    return job.id;
  }

  cancel(id: string): boolean {
    const job = this.jobs.find((j) => j.id === id);
    if (!job || !ACTIVE.includes(job.state)) return false;
    this.controllers.get(id)?.abort();
    if (job.state === 'queued') {
      job.state = 'cancelled';
      this.emit();
      this.settle();
    }
    return true;
  }

  retry(id: string): boolean {
    const job = this.jobs.find((j) => j.id === id);
    if (!job || (job.state !== 'failed' && job.state !== 'cancelled')) return false;
    Object.assign(job, { state: 'queued', received: 0, total: null, attempts: 0, error: null });
    this.emit();
    this.pump();
    return true;
  }

  /** Remove da lista as tarefas terminadas. */
  clearFinished(): void {
    for (let i = this.jobs.length - 1; i >= 0; i--) if (!ACTIVE.includes(this.jobs[i]!.state)) this.jobs.splice(i, 1);
    this.emit();
  }

  /** Resolve quando não houver nada na fila nem em andamento. */
  idle(): Promise<void> {
    if (this.activeCount === 0) return Promise.resolve();
    return new Promise((r) => this.idleWaiters.push(r));
  }

  private emit(): void {
    this.opts.onChange?.(this.list());
  }

  private settle(): void {
    if (this.activeCount === 0) for (const r of this.idleWaiters.splice(0)) r();
  }

  private pump(): void {
    while (this.running < this.concurrency) {
      const job = this.jobs.find((j) => j.state === 'queued' && !this.controllers.has(j.id));
      if (!job) break;
      this.running++;
      void this.work(job).finally(() => {
        this.running--;
        this.pump();
        this.settle();
      });
    }
  }

  private async work(job: DownloadJob): Promise<void> {
    const ac = new AbortController();
    this.controllers.set(job.id, ac);
    let lastEmit = 0;
    try {
      for (;;) {
        job.state = 'downloading';
        job.attempts++;
        job.received = 0;
        this.emit();
        try {
          const out = await this.installer.install(job.chart, job.destDir, {
            noVideo: job.noVideo,
            subDir: job.subDir,
            signal: ac.signal,
            onProgress: (received, total) => {
              job.received = received;
              job.total = total;
              const now = Date.now();
              if (now - lastEmit >= this.progressMs) {
                lastEmit = now;
                this.emit();
              }
            },
          });
          job.state = out.status === 'installed' ? 'done' : 'already';
          job.path = out.status === 'installed' ? out.record.path : out.path;
          job.record = out.record;
          job.error = null;
          return;
        } catch (e) {
          const err = e instanceof InstallError ? e : new InstallError('disk', (e as Error)?.message ?? String(e));
          if (ac.signal.aborted || err.kind === 'cancelled') {
            job.state = 'cancelled';
            job.error = null;
            return;
          }
          if (RETRYABLE.includes(err.kind) && job.attempts <= this.retries) {
            job.error = { kind: err.kind, message: err.message };
            this.emit();
            const waited = await this.wait(this.retryDelayMs * 2 ** (job.attempts - 1), ac.signal);
            if (!waited) {
              job.state = 'cancelled';
              job.error = null;
              return;
            }
            continue;
          }
          job.state = 'failed';
          job.error = { kind: err.kind, message: err.message };
          return;
        }
      }
    } finally {
      this.controllers.delete(job.id);
      this.emit();
    }
  }

  private wait(ms: number, signal: AbortSignal): Promise<boolean> {
    return new Promise((resolve) => {
      if (signal.aborted) return resolve(false);
      const t = setTimeout(() => {
        signal.removeEventListener('abort', onAbort);
        resolve(true);
      }, ms);
      const onAbort = () => {
        clearTimeout(t);
        resolve(false);
      };
      signal.addEventListener('abort', onAbort, { once: true });
    });
  }
}
