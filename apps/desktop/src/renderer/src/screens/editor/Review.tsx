import { useState } from 'react';
import type { SongDTO } from '@ycs/services';
import { Icon } from '../../components/Icon';
import { IdentifyDialog, describe } from '../../components/IdentifyDialog';
import { StatePill, useAction, useToast } from '../../components/ui';
import { api } from '../../api';
import type { EditorCtx } from '../Editor';
import { tx } from '../../i18n';
import { ChartFinderDialog, PendingYargNotice, SourcesOffLink, useSourcesStatus } from '../../components/ChartFinder';
import { BatchFinderDialog } from '../../components/BatchFinder';

export function Review({ ctx }: { ctx: EditorCtx }) {
  const { vm, exec, library } = ctx;
  const run = useAction();
  const toast = useToast();
  const [fixing, setFixing] = useState<SongDTO | null>(null);
  const [selectedFixes, setSelectedFixes] = useState<Set<string>>(() => new Set(vm.sourceFixes.map((f) => f.songEntryId)));
  const [showInfo, setShowInfo] = useState(false);
  const [finding, setFinding] = useState<SongDTO | null>(null);
  const [batchOpen, setBatchOpen] = useState(false);
  const [sources] = useSourcesStatus();

  const songs = vm.tiers.flatMap((t) => t.songs.map((s) => ({ s, tier: t })));
  const pending = songs.filter(({ s }) => s.state === 'unresolved' || s.state === 'ambiguous');
  const unverified = songs.filter(({ s }) => s.state === 'manual-unverified');
  const errors = vm.issues.filter((i) => i.severity === 'error');
  const warnings = vm.issues.filter((i) => i.severity === 'warning');
  const infos = vm.issues.filter((i) => i.severity === 'info');
  const r = vm.readiness;

  const loadHints = () =>
    run(async () => {
      const res = await api.projects.chartHintsDialog(vm.summary.id);
      if (!res) return;
      ctx.setVm(res.vm);
      toast(
        'ok',
        res.skipped > 0
          ? tx(`Dicas carregadas para ${res.loaded} música(s); ${res.skipped} ignorada(s).`, `Hints loaded for ${res.loaded} song(s); ${res.skipped} ignored.`)
          : tx(`Dicas carregadas para ${res.loaded} música(s).`, `Hints loaded for ${res.loaded} song(s).`),
      );
    });

  const songRow = ({ s, tier }: { s: SongDTO; tier: { index: number; name: string } }) => (
    <div className="issue" key={s.entryId} style={{ gridTemplateColumns: 'auto 1fr auto', alignItems: 'center' }}>
      <StatePill state={s.state} />
      <div>
        <div style={{ fontWeight: 600 }}>
          {s.title} <span className="muted small">· {tx('capítulo', 'chapter')} {tier.index + 1}</span>
        </div>
        <div className="small muted mono">{describe(s)}</div>
        <div className="small muted">{s.reasons.join(' ')}</div>
        {s.sharedHint && (
          <div className="small muted">
            {tx('Chart indicada pela campanha', 'Chart suggested by the campaign')}: {s.sharedHint.title} — {s.sharedHint.artist}
            {s.sharedHint.charter ? ` (${s.sharedHint.charter})` : ''}
          </div>
        )}
        {s.pending && <span className="pill info" style={{ marginTop: 4 }}>{tx('Instalada, aguardando o YARG', 'Installed, waiting for YARG')}</span>}
      </div>
      <div className="row" style={{ gap: 6 }}>
        {sources?.enabled && (s.state === 'unresolved' || s.state === 'ambiguous') && (
          <button className="btn sm cf-open" title={tx('Buscar esta música no Chorus Encore', 'Search this song on Chorus Encore')} onClick={() => setFinding(s)}>
            <Icon name="download" size={14} /> {tx('Buscar chart', 'Find chart')}
          </button>
        )}
        <button className="btn sm" onClick={() => setFixing(s)}>
          <Icon name="link" size={14} /> {tx('Corrigir', 'Fix')}
        </button>
      </div>
    </div>
  );

  return (
    <div style={{ maxWidth: 1000 }}>
      {r.canExport ? (
        <div className="callout ok">
          <Icon name="check" />
          <div>
            <strong>{tx('Pronta para exportar.', 'Ready to export.')}</strong> {unverified.length > 0 ? tx(`${unverified.length} música(s) com Source informada à mão ainda não verificada(s) no jogo.`, `${unverified.length} song(s) with a hand-entered Source not yet verified in the game.`) : tx('Todas as músicas estão identificadas.', 'All songs are identified.')}
            {!vm.libraryLoaded && tx(' (Carregue o songs.json para conferir as músicas contra a biblioteca.)', ' (Load songs.json to check the songs against the library.)')}
          </div>
        </div>
      ) : (
        <div className="callout err">
          <Icon name="alert" />
          <div>
            <strong>{tx(`${r.blockers.length} item(ns) bloqueiam a exportação.`, `${r.blockers.length} item(s) block the export.`)}</strong> {tx('Corrija os itens abaixo.', 'Fix the items below.')}
            {pending.length > 0 && tx(' Músicas pendentes não seriam reconhecidas pelo YARG (artista em branco no menu).', ' Pending songs would not be recognized by YARG (blank artist in the menu).')}
          </div>
        </div>
      )}

      <PendingYargNotice style={{ marginTop: 12 }} count={songs.filter(({ s }) => s.pending).length} />

      {vm.sourceFixes.length > 0 && (
        <>
          <div className="section-title">{tx('Correções propostas pelas referências', 'Fixes proposed by the references')}</div>
          <div className="panel">
            <div className="issue" style={{ gridTemplateColumns: '1fr auto' }}>
              <div className="small muted">
                {tx(
                  'Há campanhas de referência (confirmadas no jogo) com o mesmo Artist/Title/Charter e outra Source. Os IDs das músicas são mantidos.',
                  'There are reference campaigns (confirmed in game) with the same Artist/Title/Charter and a different Source. The song IDs are kept.',
                )}
              </div>
              <button
                className="btn primary sm"
                disabled={selectedFixes.size === 0}
                onClick={() => void exec({ type: 'applySourceFixes', entryIds: [...selectedFixes] })}
              >
                {tx('Aplicar', 'Apply')} {selectedFixes.size}
              </button>
            </div>
            {vm.sourceFixes.map((f) => (
              <label key={f.songEntryId} className="issue" style={{ gridTemplateColumns: '22px 1fr auto', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={selectedFixes.has(f.songEntryId)}
                  onChange={(e) => {
                    const next = new Set(selectedFixes);
                    if (e.target.checked) next.add(f.songEntryId);
                    else next.delete(f.songEntryId);
                    setSelectedFixes(next);
                  }}
                />
                <div>
                  <b>{f.label}</b>: Source <span className="mono">{f.from}</span> → <span className="mono" style={{ color: 'var(--ok)' }}>{f.to}</span>
                </div>
                <span className="small muted">{f.reference}</span>
              </label>
            ))}
          </div>
        </>
      )}

      {vm.sourceConflicts.length > 0 && (
        <>
          <div className="section-title">{tx('Divergências de Source', 'Source mismatches')} ({vm.sourceConflicts.length})</div>
          <div className="panel">
            {vm.sourceConflicts.map((c, k) => (
              <div className="issue" key={k}>
                <Icon name="alert" size={16} />
                <div style={{ color: 'var(--warn)' }}>{c}</div>
                <span />
              </div>
            ))}
            <div className="issue small muted">
              <span />
              <div>
                {tx(
                  'Vale a evidência mais forte (confirmado no jogo > pasta de músicas > manual). Se a música aparecer com artista em branco no YARG, troque a Source com Corrigir.',
                  'The strongest evidence wins (confirmed in game > songs folder > manual). If the song shows a blank artist in YARG, change the Source with Fix.',
                )}
              </div>
              <span />
            </div>
          </div>
        </>
      )}

      {pending.length > 0 && (
        <>
          <div className="row" style={{ alignItems: 'center' }}>
            <div className="section-title" style={{ flex: 1 }}>{tx('Músicas pendentes', 'Pending songs')} ({pending.length})</div>
            <button className="btn sm ghost" title={tx('Arquivo .chart-sources.json enviado junto com a campanha', 'The .chart-sources.json file sent along with the campaign')} onClick={() => void loadHints()}>
              <Icon name="link" size={14} /> {tx('Carregar dicas de charts…', 'Load chart hints…')}
            </button>
            {sources && !sources.enabled && <SourcesOffLink small count={pending.length} />}
            {sources?.enabled && pending.length > 1 && (
              <button className="btn sm bf-open" title={tx('Busca no Chorus Encore todas as músicas pendentes', 'Searches Chorus Encore for every pending song')} onClick={() => setBatchOpen(true)}>
                <Icon name="download" size={14} /> {tx(`Buscar todas (${pending.length})`, `Find all (${pending.length})`)}
              </button>
            )}
          </div>
          {vm.chartHints > 0 && (
            <div className="callout info" style={{ marginBottom: 10 }}>
              <Icon name="info" />
              <div>
                {tx(`Esta campanha veio com dicas de charts para ${vm.chartHints} música(s). A busca procura primeiro a mesma chart que o autor usou.`, `This campaign came with chart hints for ${vm.chartHints} song(s). The search looks for the same chart the author used first.`)}
                {!sources?.enabled && tx(' Ative a busca em Configurações › Fontes de charts.', ' Turn on search in Settings › Chart sources.')}
              </div>
            </div>
          )}
          <div className="panel">{pending.map(songRow)}</div>
        </>
      )}

      {unverified.length > 0 && (
        <>
          <div className="section-title">{tx('Não verificadas', 'Not verified')} ({unverified.length})</div>
          <div className="panel">{unverified.map(songRow)}</div>
        </>
      )}

      {(errors.length > 0 || warnings.length > 0) && (
        <>
          <div className="section-title">{tx('Validação', 'Validation')} ({vm.profileLabel})</div>
          <div className="panel">
            {[...errors, ...warnings].map((i, k) => (
              <div className="issue" key={k}>
                <Icon name="alert" size={16} />
                <div>
                  <div style={{ color: i.severity === 'error' ? 'var(--err)' : 'var(--warn)' }}>{i.message}</div>
                  <div className="code">
                    {i.code}
                    {i.path ? ` · ${i.path}` : ''}
                  </div>
                </div>
                {i.code === 'media.missing' && i.path === 'BackgroundImageName' ? (
                  <div className="row" style={{ gap: 6 }}>
                    <button className="btn sm" onClick={() => void run(() => api.projects.backgroundDialog(vm.summary.id)).then((v) => v && ctx.setVm(v))}>
                      <Icon name="image" size={14} /> {tx('Escolher imagem', 'Choose image')}
                    </button>
                    <button className="btn sm ghost" onClick={() => void run(() => api.projects.removeBackground(vm.summary.id)).then((v) => v && ctx.setVm(v))}>
                      {tx('Sem fundo', 'No background')}
                    </button>
                  </div>
                ) : (
                  <span />
                )}
              </div>
            ))}
          </div>
        </>
      )}

      {infos.length > 0 && (
        <button className="btn ghost sm" style={{ marginTop: 12 }} onClick={() => setShowInfo(!showInfo)}>
          <Icon name="info" size={14} /> {showInfo ? tx(`Ocultar ${infos.length} informação(ões)`, `Hide ${infos.length} note(s)`) : tx(`Mostrar ${infos.length} informação(ões)`, `Show ${infos.length} note(s)`)}
        </button>
      )}
      {showInfo && (
        <div className="panel" style={{ marginTop: 8 }}>
          {infos.map((i, k) => (
            <div className="issue" key={k}>
              <Icon name="info" size={16} />
              <div className="muted">
                {i.message} <span className="code">{i.code}</span>
              </div>
              <span />
            </div>
          ))}
        </div>
      )}

      <div className="section-title">{tx('Mudanças desde o original', 'Changes since the original')} ({vm.changes.length})</div>
      <div className="panel">
        {vm.changes.length === 0 && <div className="empty small" style={{ padding: 20 }}>{tx('Nenhuma mudança em relação ao arquivo importado/criado.', 'No changes compared with the imported/created file.')}</div>}
        {vm.changes.map((c, k) => (
          <div className="diff-row" key={k}>
            <span className={`pill ${c.kind === 'removed' ? 'err' : c.kind === 'added' ? 'ok' : c.kind === 'moved' ? 'info' : 'warn'}`}>
              {{ changed: tx('alterado', 'changed'), added: tx('novo', 'added'), removed: tx('removido', 'removed'), moved: tx('movido', 'moved') }[c.kind]}
            </span>
            <div>
              <div>
                <b>{c.label}</b> <span className="muted small">{c.path.replace(/\[[0-9a-f-]{36}\]/g, '')}</span>
              </div>
              {c.kind === 'changed' && (
                <div className="vals">
                  <del>{fmt(c.before)}</del> → <ins>{fmt(c.after)}</ins>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {batchOpen && (
        <BatchFinderDialog
          title={tx('Buscar as músicas pendentes', 'Find the pending songs')}
          items={pending.map(({ s, tier }) => ({
            key: s.entryId,
            target: { kind: 'project', projectId: vm.summary.id, entryId: s.entryId, instrument: 'any' },
            title: s.title,
            artist: s.artist ?? '',
            where: tx(`capítulo ${tier.index + 1}`, `chapter ${tier.index + 1}`),
          }))}
          onClose={() => setBatchOpen(false)}
          onInstalled={() => void api.projects.get(vm.summary.id).then(ctx.setVm).catch(() => {})}
        />
      )}
      {finding && (
        <ChartFinderDialog
          target={{ kind: 'project', projectId: vm.summary.id, entryId: finding.entryId, instrument: 'any' }}
          title={finding.title}
          artist={finding.artist ?? ''}
          onClose={() => setFinding(null)}
          onInstalled={() => void api.projects.get(vm.summary.id).then(ctx.setVm).catch(() => {})}
        />
      )}
      {fixing && (
        <IdentifyDialog
          mode={{ kind: 'fix', song: fixing }}
          library={library}
          onClose={() => setFixing(null)}
          onConfirm={async (res) => {
            const s = fixing;
            setFixing(null);
            await exec({ type: 'setSongIdentity', entryId: s.entryId, identity: res.identity, ...(res.rememberForChart ? { rememberForChart: res.rememberForChart } : {}) });
          }}
        />
      )}
    </div>
  );
}

function fmt(v: unknown): string {
  if (v === null || v === undefined) return '∅';
  if (typeof v === 'string') return v.length > 140 ? `${v.slice(0, 140)}…` : v;
  if (Array.isArray(v)) return `[${v.length}]`;
  if (typeof v === 'object') return '{…}';
  return String(v);
}
