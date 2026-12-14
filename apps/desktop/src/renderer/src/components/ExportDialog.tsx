import { useEffect, useState } from 'react';
import type { ExportResult, ProjectVM } from '@ycs/services';
import type { InstalledInfo } from '../../../shared/ipc';
import { api } from '../api';
import { Icon } from './Icon';
import { Modal, useAction } from './ui';
import { tx } from '../i18n';

/** Exportação com checagem de prontidão, rascunho explícito e instruções de importação no YARG. */
export function ExportDialog({ projectId, onClose, onDone }: { projectId: string; onClose: () => void; onDone?: () => void }) {
  const run = useAction();
  const [vm, setVm] = useState<ProjectVM | null>(null);
  const [installed, setInstalled] = useState<InstalledInfo[]>([]);
  const [draft, setDraft] = useState(false);
  const [hints, setHints] = useState(true);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void run(async () => {
      setVm(await api.projects.get(projectId));
      setInstalled(await api.projects.installed(projectId));
    });
  }, [projectId, run]);

  if (!vm) return null;
  const r = vm.readiness;
  const pendingOnly = !r.canExport && vm.summary.status.errors === 0 && vm.summary.status.pending > 0;
  const canGo = r.canExport || (draft && pendingOnly);

  const doExport = async () => {
    setBusy(true);
    const res = await run(() => api.projects.exportDialog(projectId, draft, hints));
    setBusy(false);
    if (res) {
      setResult(res);
      onDone?.();
    }
  };

  if (result) {
    return (
      <Modal
        title={result.ok ? tx('Campanha exportada', 'Campaign exported') : tx('Exportação bloqueada', 'Export blocked')}
        icon={result.ok ? 'check' : 'alert'}
        onClose={onClose}
        footer={
          <>
            {result.ok && result.path && (
              <button className="btn" onClick={() => void api.shell.showItem(result.path!)}>
                <Icon name="folder" /> {tx('Mostrar na pasta', 'Show in folder')}
              </button>
            )}
            <button className="btn primary" onClick={onClose}>
              {tx('Concluir', 'Done')}
            </button>
          </>
        }
      >
        {result.ok ? (
          <>
            <div className="callout ok">
              <Icon name="check" />
              <div>
                <strong>{result.path}</strong>
                <div className="small muted">{tx('Id da campanha', 'Campaign Id')}: {result.presetId}{result.draft ? tx(' · RASCUNHO com pendências', ' · DRAFT with pending items') : ''}</div>
              </div>
            </div>
            {result.hints.count > 0 && result.hints.path && (
              <div className="callout info" style={{ marginTop: 12 }}>
                <Icon name="info" />
                <div>
                  <strong>{result.hints.path}</strong>
                  <div className="small">
                    {tx(`Dicas de charts do Chorus Encore para ${result.hints.count} música(s). Envie este arquivo junto com o .preset: quem importar acha as mesmas charts. O YARG não usa este arquivo.`, `Chorus Encore chart hints for ${result.hints.count} song(s). Send this file along with the .preset: whoever imports it finds the same charts. YARG does not use this file.`)}
                  </div>
                </div>
              </div>
            )}
            {/* Só avisos novos da exportação (ex.: arquivo de dicas não gravado); os de antes já apareceram. */}
            {result.warnings.some((w) => !vm.readiness.warnings.includes(w)) && <IssueList items={result.warnings.filter((w) => !vm.readiness.warnings.includes(w))} kind="warn" />}
            <h4 style={{ margin: '18px 0 8px' }}>{tx('Como instalar no YARG', 'How to install in YARG')}</h4>
            <ol style={{ margin: 0, paddingLeft: 20, color: 'var(--text-2)' }}>
              <li>
                {tx('Abra o YARG', 'Open YARG')} → <b>Settings › Presets</b> → Preset Type: <b>Career Presets</b> → <b>Import</b>.
              </li>
              <li>{tx('Escolha o arquivo exportado.', 'Choose the exported file.')}</li>
              <li>
                {tx('Jogue por', 'Play it from')} <b>Game Modes › Career</b>.
              </li>
            </ol>
            <p className="small muted" style={{ marginTop: 14 }}>
              {tx('Compatibilidade só é confirmada depois de ver a campanha no jogo (músicas com artista preenchido = reconhecidas).', 'Compatibility is only confirmed after seeing the campaign in the game (songs with the artist filled in = recognized).')}
            </p>
          </>
        ) : (
          <IssueList items={result.blockers} kind="err" />
        )}
      </Modal>
    );
  }

  return (
    <Modal
      title={tx('Exportar .preset', 'Export .preset')}
      icon="download"
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            {tx('Cancelar', 'Cancel')}
          </button>
          <button className="btn primary" disabled={!canGo || busy} onClick={() => void doExport()}>
            <Icon name="download" /> {tx('Escolher local e exportar', 'Choose location and export')}
          </button>
        </>
      }
    >
      <div className="row" style={{ marginBottom: 14 }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 16 }}>{vm.summary.name}</div>
          <div className="small muted">
            {tx(`${vm.summary.tierCount} capítulos · ${vm.summary.songCount} músicas`, `${vm.summary.tierCount} chapters · ${vm.summary.songCount} songs`)} · Id {vm.summary.presetId}
          </div>
        </div>
      </div>

      {r.canExport ? (
        <div className="callout ok">
          <Icon name="check" />
          <div>
            <strong>{tx('Pronta para exportar.', 'Ready to export.')}</strong> {tx('Estrutura válida e todas as músicas identificadas', 'Valid structure and all songs identified')}
            {vm.libraryLoaded ? '' : tx(' (sem biblioteca carregada para conferir)', ' (no library loaded to check against)')}.
          </div>
        </div>
      ) : (
        <>
          <div className="callout err">
            <Icon name="alert" />
            <div>
              <strong>{tx(`${r.blockers.length} item(ns) bloqueiam a exportação.`, `${r.blockers.length} item(s) block the export.`)}</strong> {tx('Corrija na aba Revisão.', 'Fix them in the Review tab.')}
            </div>
          </div>
          <IssueList items={r.blockers.slice(0, 8)} kind="err" more={r.blockers.length - 8} />
          {pendingOnly && (
            <label className="checkbox" style={{ marginTop: 12 }}>
              <input type="checkbox" checked={draft} onChange={(e) => setDraft(e.target.checked)} />
              {tx('Exportar mesmo assim como', 'Export anyway as a')} <b>{tx('rascunho', 'draft')}</b>{' '}
              {tx('(músicas pendentes não serão reconhecidas no jogo)', '(pending songs will not be recognized in the game)')}
            </label>
          )}
        </>
      )}

      <label className="checkbox" style={{ marginTop: 12 }} title={tx('Só entram charts instaladas pelo Career Studio ou indicadas por quem compartilhou a campanha. Sem caminhos nem dados pessoais.', 'Only charts installed by Career Studio or suggested by whoever shared the campaign. No paths or personal data.')}>
        <input type="checkbox" checked={hints} onChange={(e) => setHints(e.target.checked)} />
        {tx('Gravar também as dicas de charts (.chart-sources.json) para quem receber a campanha', 'Also save chart hints (.chart-sources.json) for whoever receives the campaign')}
      </label>

      {installed.length > 0 && (
        <div className="callout warn" style={{ marginTop: 14 }}>
          <Icon name="alert" />
          <div>
            <strong>
              {tx('Esta campanha (mesmo Id) já está instalada no YARG', 'This campaign (same Id) is already installed in YARG')} ({installed.map((i) => i.channel).join(', ')}).
            </strong>{' '}
            {tx('O Import do jogo recusa Ids já instalados. Para testar uma versão nova sem tocar no save atual, use', "The game's Import refuses Ids that are already installed. To test a new version without touching the current save, use")}{' '}
            <b>{tx('Duplicar', 'Duplicate')}</b> {tx('na estante (cria IDs novos).', 'on the shelf (creates new IDs).')}
          </div>
        </div>
      )}

      {r.warnings.length > 0 && (
        <>
          <div className="section-title" style={{ marginTop: 18 }}>
            {tx('Avisos', 'Warnings')} ({r.warnings.length})
          </div>
          <IssueList items={r.warnings.slice(0, 6)} kind="warn" more={r.warnings.length - 6} />
        </>
      )}
    </Modal>
  );
}

function IssueList({ items, kind, more = 0 }: { items: string[]; kind: 'err' | 'warn'; more?: number }) {
  return (
    <div className="panel" style={{ marginTop: 10 }}>
      {items.map((t, i) => (
        <div className="issue" key={i}>
          <Icon name="alert" size={16} className={kind === 'err' ? '' : ''} />
          <div style={{ color: kind === 'err' ? 'var(--err)' : 'var(--warn)' }}>{t}</div>
          <span />
        </div>
      ))}
      {more > 0 && <div className="issue muted small"><span /> <div>{tx(`+ ${more} outros`, `+ ${more} more`)}</div><span /></div>}
    </div>
  );
}
