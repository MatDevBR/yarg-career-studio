import { useCallback, useEffect, useState } from 'react';
import type { EditorCommand, LibraryDTO, ProjectVM } from '@ycs/services';
import { api } from '../api';
import { Icon } from '../components/Icon';
import { ExportDialog } from '../components/ExportDialog';
import { coverStyle, useAction } from '../components/ui';
import { Overview } from './editor/Overview';
import { Setlist } from './editor/Setlist';
import { Progression } from './editor/Progression';
import { Review } from './editor/Review';
import { tx } from '../i18n';

export type Tab = 'overview' | 'setlist' | 'progression' | 'review';
const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: tx('Visão geral', 'Overview') },
  { id: 'setlist', label: 'Setlist' },
  { id: 'progression', label: tx('Progressão', 'Progression') },
  { id: 'review', label: tx('Revisão', 'Review') },
];

export interface EditorCtx {
  vm: ProjectVM;
  library: LibraryDTO | null;
  exec: (cmd: EditorCommand) => Promise<ProjectVM | undefined>;
  setVm: (vm: ProjectVM) => void;
  setLibrary: (l: LibraryDTO) => void;
  goTab: (t: Tab) => void;
}

export function Editor(props: {
  projectId: string;
  tab: Tab;
  onTab: (t: Tab) => void;
  onBack: () => void;
  library: LibraryDTO | null;
  setLibrary: (l: LibraryDTO) => void;
  onChanged: () => void;
}) {
  const run = useAction();
  const [vm, setVm] = useState<ProjectVM | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    setVm(null);
    void run(async () => setVm(await api.projects.get(props.projectId)));
  }, [props.projectId, props.library, run]);

  const exec = useCallback(
    async (cmd: EditorCommand) => {
      const next = await run(() => api.projects.command(props.projectId, cmd));
      if (next) {
        setVm(next);
        props.onChanged();
      }
      return next;
    },
    [props.projectId, run, props.onChanged],
  );

  const undo = useCallback(async () => {
    const next = await run(() => api.projects.undo(props.projectId));
    if (next) setVm(next);
  }, [props.projectId, run]);
  const redo = useCallback(async () => {
    const next = await run(() => api.projects.redo(props.projectId));
    if (next) setVm(next);
  }, [props.projectId, run]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, select')) return;
      if (e.ctrlKey && e.key.toLowerCase() === 'z' && !e.shiftKey) (e.preventDefault(), void undo());
      if (e.ctrlKey && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) (e.preventDefault(), void redo());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);

  if (!vm) return <div className="loading">{tx('Carregando projeto…', 'Loading project…')}</div>;
  const s = vm.summary;
  const reviewCount = s.status.errors + s.status.pending;
  const ctx: EditorCtx = { vm, library: props.library, exec, setVm, setLibrary: props.setLibrary, goTab: props.onTab };

  return (
    <div className="main">
      <div className="editor-head">
        <button className="btn ghost icon-btn" onClick={props.onBack} title={tx('Voltar à estante', 'Back to the shelf')}>
          <Icon name="back" />
        </button>
        <div className="art" style={coverStyle(s.backgroundUrl, s.name)} />
        <div style={{ minWidth: 0 }}>
          <h1>{s.name || tx('Sem nome', 'Untitled')}</h1>
          <div className="meta">
            {tx(`${s.tierCount} capítulos · ${s.songCount} músicas · ${s.nominalStars} estrelas nominais`, `${s.tierCount} chapters · ${s.songCount} songs · ${s.nominalStars} nominal stars`)} ·{' '}
            {s.origin.kind === 'imported' ? tx(`importada de ${s.origin.fileName}`, `imported from ${s.origin.fileName}`) : s.origin.kind === 'duplicated' ? tx('cópia com IDs novos', 'copy with new IDs') : s.origin.kind === 'ai' ? tx('criada com IA', 'created with AI') : s.origin.kind === 'game' ? tx(`recriação não oficial de ${s.origin.gameTitle}`, `unofficial recreation of ${s.origin.gameTitle}`) : tx('criada aqui', 'created here')}
          </div>
        </div>
        <div className="spacer" />
        {s.status.errors === 0 && s.status.pending === 0 ? (
          <span className="pill ok">
            <span className="dot" /> {tx('Pronta para exportar', 'Ready to export')}
          </span>
        ) : (
          <button className="pill err" style={{ border: 0, cursor: 'pointer' }} onClick={() => props.onTab('review')}>
            <span className="dot" /> {tx(`${reviewCount} pendência${reviewCount > 1 ? 's' : ''}`, `${reviewCount} pending item${reviewCount > 1 ? 's' : ''}`)}
          </button>
        )}
        {s.status.unverified > 0 && <span className="pill warn">{tx(`${s.status.unverified} não verificada${s.status.unverified > 1 ? 's' : ''}`, `${s.status.unverified} not verified`)}</span>}
        <button className="btn ghost icon-btn" disabled={!vm.canUndo} onClick={() => void undo()} title={tx('Desfazer (Ctrl+Z)', 'Undo (Ctrl+Z)')}>
          <Icon name="undo" />
        </button>
        <button className="btn ghost icon-btn" disabled={!vm.canRedo} onClick={() => void redo()} title={tx('Refazer (Ctrl+Y)', 'Redo (Ctrl+Y)')}>
          <Icon name="redo" />
        </button>
        <button className="btn primary" onClick={() => setExporting(true)}>
          <Icon name="download" /> {tx('Exportar .preset', 'Export .preset')}
        </button>
      </div>
      <div className="tabs">
        {TABS.map((t) => (
          <button key={t.id} className={`tab ${props.tab === t.id ? 'active' : ''}`} onClick={() => props.onTab(t.id)}>
            {t.label}
            {t.id === 'review' && reviewCount > 0 && <span className="count">{reviewCount}</span>}
            {t.id === 'review' && reviewCount === 0 && s.status.warnings + s.status.unverified > 0 && <span className="count warn">{s.status.warnings + s.status.unverified}</span>}
          </button>
        ))}
      </div>
      <div className="page" style={props.tab === 'setlist' ? { overflow: 'hidden', display: 'flex', flexDirection: 'column', paddingBottom: 20 } : undefined}>
        {props.tab === 'overview' && <Overview ctx={ctx} />}
        {props.tab === 'setlist' && <Setlist ctx={ctx} />}
        {props.tab === 'progression' && <Progression ctx={ctx} />}
        {props.tab === 'review' && <Review ctx={ctx} />}
      </div>
      {exporting && <ExportDialog projectId={props.projectId} onClose={() => setExporting(false)} onDone={() => void api.projects.get(props.projectId).then(setVm)} />}
    </div>
  );
}
