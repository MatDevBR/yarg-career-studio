import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { ResolutionState } from '@ycs/services';
import { Icon } from './Icon';
import { locale, tx } from '../i18n';

// ------------------------------------------------------------ modal

export function Modal(props: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean; icon?: string }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && props.onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [props.onClose]);
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className={`modal ${props.wide ? 'wide' : ''}`} role="dialog" aria-modal="true">
        <div className="modal-head">
          {props.icon && <Icon name={props.icon} />}
          <h3>{props.title}</h3>
          <div className="spacer" />
          <button className="btn ghost icon-btn" onClick={props.onClose} aria-label={tx('Fechar', 'Close')}>
            <Icon name="x" />
          </button>
        </div>
        <div className="modal-body">{props.children}</div>
        {props.footer && <div className="modal-foot">{props.footer}</div>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------ toasts

type Toast = { id: number; kind: 'ok' | 'err' | 'info'; text: string };
const ToastCtx = createContext<(kind: Toast['kind'], text: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((kind: Toast['kind'], text: string) => {
    const id = Date.now() + Math.random();
    setItems((xs) => [...xs, { id, kind, text }]);
    setTimeout(() => setItems((xs) => xs.filter((t) => t.id !== id)), kind === 'err' ? 8000 : 4000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            <Icon name={t.kind === 'err' ? 'alert' : t.kind === 'ok' ? 'check' : 'info'} />
            <div>{t.text}</div>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/** Executa uma ação assíncrona mostrando erro em toast. */
export function useAction() {
  const toast = useToast();
  return useCallback(
    async <T,>(fn: () => Promise<T>, okText?: string): Promise<T | undefined> => {
      try {
        const v = await fn();
        if (okText) toast('ok', okText);
        return v;
      } catch (err) {
        toast('err', err instanceof Error ? err.message : String(err));
        return undefined;
      }
    },
    [toast],
  );
}

// ------------------------------------------------------------ status

export const STATE_LABEL: Record<ResolutionState, string> = {
  resolved: tx('Identificada', 'Identified'),
  'manual-unverified': tx('Não verificada', 'Not verified'),
  ambiguous: tx('Ambígua', 'Ambiguous'),
  unresolved: tx('Não resolvida', 'Unresolved'),
};
const STATE_CLASS: Record<ResolutionState, string> = { resolved: 'ok', 'manual-unverified': 'warn', ambiguous: 'err', unresolved: 'err' };

export function StatePill({ state, compact }: { state: ResolutionState; compact?: boolean }) {
  return (
    <span className={`pill ${STATE_CLASS[state]}`} title={STATE_LABEL[state]}>
      <span className="dot" />
      {!compact && STATE_LABEL[state]}
    </span>
  );
}

export function Field(props: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="field">
      <label>{props.label}</label>
      {props.children}
      {props.hint && <div className="hint">{props.hint}</div>}
    </div>
  );
}

/** Input que só confirma ao sair do campo/Enter (uma edição = um passo de desfazer). */
export function CommitInput(props: {
  value: string | null;
  onCommit: (v: string) => void;
  placeholder?: string;
  multiline?: boolean;
  className?: string;
  type?: 'text' | 'number';
  min?: number;
}) {
  const [v, setV] = useState(props.value ?? '');
  useEffect(() => setV(props.value ?? ''), [props.value]);
  const commit = () => {
    if (v !== (props.value ?? '')) props.onCommit(v);
  };
  if (props.multiline) {
    return <textarea className={`textarea ${props.className ?? ''}`} value={v} placeholder={props.placeholder} onChange={(e) => setV(e.target.value)} onBlur={commit} />;
  }
  return (
    <input
      className={`input ${props.className ?? ''}`}
      value={v}
      type={props.type ?? 'text'}
      min={props.min}
      placeholder={props.placeholder}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') setV(props.value ?? '');
      }}
    />
  );
}

// ------------------------------------------------------------ utilidades visuais

/** Gradiente determinístico a partir do nome (capa provisória quando não há arte). */
export function coverGradient(seed: string): string {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const a = h % 360;
  const b = (a + 40 + (h % 80)) % 360;
  return `linear-gradient(160deg, hsl(${a} 70% 34%), hsl(${b} 75% 16%) 70%, #0a0c11)`;
}

export function coverStyle(url: string | null, seed: string): React.CSSProperties {
  return url ? { backgroundImage: `url("${url}")` } : { backgroundImage: coverGradient(seed) };
}

export function fmtDate(iso: string): string {
  return new Date(iso).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' });
}

export function fmtLength(ms: number | null): string {
  if (ms === null) return '';
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function normalize(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}
