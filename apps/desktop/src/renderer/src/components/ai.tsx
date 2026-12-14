/** Peças compartilhadas do modo IA: tarefa com progresso/cancelamento, prévia de custo, selos. */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { Confidence } from '@ycs/core';
import type { EstimateDTO } from '@ycs/services';
import { api } from '../api';
import { Icon } from './Icon';
import { useToast } from './ui';
import { fmtNumber, tx } from '../i18n';

function newJobId(): string {
  return typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `job-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}

/** Executa uma tarefa de IA com id (para cancelar) e mensagens de progresso vindas do main. */
export function useAiJob() {
  const toast = useToast();
  const [job, setJob] = useState<{ id: string; message: string } | null>(null);

  useEffect(
    () =>
      api.ai.onProgress((e) => {
        setJob((j) => (j && j.id === e.jobId ? { ...j, message: e.message } : j));
      }),
    [],
  );

  const start = useCallback(
    async <T,>(initial: string, fn: (jobId: string) => Promise<T>): Promise<T | undefined> => {
      const id = newJobId();
      setJob({ id, message: initial });
      try {
        return await fn(id);
      } catch (err) {
        const code = (err as { code?: string }).code;
        if (code === 'cancelled') toast('info', tx('Tarefa cancelada.', 'Task cancelled.'));
        else toast('err', err instanceof Error ? err.message : String(err));
        return undefined;
      } finally {
        setJob(null);
      }
    },
    [toast],
  );

  const cancel = useCallback(() => {
    if (job) void api.ai.cancel(job.id);
  }, [job]);

  return { job, start, cancel, busy: job !== null };
}

export function JobBar({ job, onCancel }: { job: { message: string } | null; onCancel: () => void }) {
  if (!job) return null;
  return (
    <div className="callout info ai-job" role="status">
      <span className="spinner" />
      <div style={{ flex: 1 }}>{job.message}</div>
      <button className="btn sm" onClick={onCancel}>
        <Icon name="x" size={14} /> {tx('Cancelar', 'Cancel')}
      </button>
    </div>
  );
}

export function fmtUsd(v: number | null): string {
  if (v === null) return tx('desconhecido', 'unknown');
  if (v < 0.01) return `US$ ${v.toFixed(4)}`;
  return `US$ ${v.toFixed(2)}`;
}

/** Prévia antes de gastar: o que vai ser enviado, tokens, buscas, imagens e custo estimado. */
export function EstimateBox(props: { est: EstimateDTO | null; loading?: boolean; confirmOver: boolean; setConfirmOver: (v: boolean) => void; children?: ReactNode }) {
  const { est } = props;
  if (props.loading) return <div className="estimate muted small">{tx('Calculando estimativa…', 'Calculating estimate…')}</div>;
  if (!est) return null;
  const e = est.estimate;
  return (
    <div className={`estimate ${est.overBudget ? 'over' : ''}`}>
      <div className="estimate-head">
        <Icon name="shield" size={16} />
        <b>{tx('Antes de enviar', 'Before sending')}</b>
        <span className="spacer" />
        <span className="estimate-usd" title={tx('Estimativa aproximada; o valor real depende do provedor.', 'Rough estimate; the real amount depends on the provider.')}>
          ≈ {fmtUsd(e.usd)}
        </span>
      </div>
      <div className="estimate-grid small">
        <span>{tx('Tokens de entrada', 'Input tokens')} ≈ {fmtNumber(e.inputTokens)}</span>
        <span>{tx('Saída até', 'Output up to')} ≈ {fmtNumber(e.outputTokens)}</span>
        {e.webSearches > 0 && <span>{tx('Buscas web até', 'Web searches up to')} {e.webSearches}</span>}
        {e.images > 0 && <span>{tx(`${e.images} imagem(ns)`, `${e.images} image(s)`)}</span>}
      </div>
      <div className="small muted" style={{ marginTop: 6 }}>
        {tx('Será enviado', 'Will be sent')}: {est.sends.join(' · ')}.
      </div>
      {est.notes.map((n, i) => (
        <div key={i} className="small" style={{ color: 'var(--warn)', marginTop: 4 }}>
          {n}
        </div>
      ))}
      {est.overBudget && (
        <label className="checkbox small" style={{ marginTop: 8, color: 'var(--warn)' }}>
          <input type="checkbox" checked={props.confirmOver} onChange={(ev) => props.setConfirmOver(ev.target.checked)} />
          {tx(
            `A estimativa passa do seu limite (US$ ${est.maxUsd?.toFixed(2)}). Autorizo esta execução mesmo assim.`,
            `The estimate exceeds your limit (US$ ${est.maxUsd?.toFixed(2)}). I authorize this run anyway.`,
          )}
        </label>
      )}
      {props.children}
    </div>
  );
}

export const CONFIDENCE_LABEL: Record<Confidence, string> = {
  confirmed: tx('confirmado', 'confirmed'),
  uncertain: tx('incerto', 'uncertain'),
  unknown: tx('desconhecido', 'unknown'),
};

export function ConfidencePill({ c }: { c: Confidence }) {
  const cls = c === 'confirmed' ? 'ok' : c === 'uncertain' ? 'warn' : 'err';
  return <span className={`pill ${cls}`}>{CONFIDENCE_LABEL[c]}</span>;
}

/** Abre uma fonte externa (o main pede confirmação). */
export function SourceLink({ url, title }: { url: string; title: string }) {
  return (
    <button className="link-btn" title={url} onClick={() => void api.shell.openExternal(url).catch(() => {})}>
      <Icon name="link" size={13} /> {title || url}
    </button>
  );
}
