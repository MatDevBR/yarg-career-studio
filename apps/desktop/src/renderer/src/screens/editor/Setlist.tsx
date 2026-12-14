import { useMemo, useState } from 'react';
import type { LibraryChartDTO, SongDTO, TierDTO } from '@ycs/services';
import { Icon } from '../../components/Icon';
import { IdentifyDialog, describe } from '../../components/IdentifyDialog';
import { CommitInput, Field, Modal, StatePill, useToast } from '../../components/ui';
import { InstrumentTags, filterCharts, type StateFilter } from '../Library';
import { ImportLibraryButton, SongsJsonHint } from '../../components/ImportLibrary';
import { ScanButton } from '../../components/ScanPanel';
import type { EditorCtx } from '../Editor';
import { tx } from '../../i18n';

const CHART_MIME = 'application/x-ycs-chart';
const SONG_MIME = 'application/x-ycs-song';

type IdentifyState = { kind: 'add'; chart: LibraryChartDTO; tierId: string; index?: number } | { kind: 'fix'; song: SongDTO } | null;

export function Setlist({ ctx }: { ctx: EditorCtx }) {
  const { vm, library, exec } = ctx;
  const toast = useToast();
  const [selected, setSelected] = useState<string | null>(vm.tiers[0]?.id ?? null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<StateFilter>('all');
  const [drums, setDrums] = useState(false);
  const [identify, setIdentify] = useState<IdentifyState>(null);
  const [editTier, setEditTier] = useState<string | null>(null);
  const [deleteTier, setDeleteTier] = useState<TierDTO | null>(null);
  const [dropTier, setDropTier] = useState<string | null>(null);
  const [dropBefore, setDropBefore] = useState<string | null>(null);

  const tierId = vm.tiers.some((t) => t.id === selected) ? selected : (vm.tiers[0]?.id ?? null);
  const inCampaign = useMemo(() => new Set(vm.tiers.flatMap((t) => t.songs.flatMap((s) => s.libraryKeys))), [vm]);
  const charts = useMemo(() => (library ? filterCharts(library.charts, q, filter, drums) : []), [library, q, filter, drums]);
  const chartByKey = useMemo(() => new Map(library?.charts.map((c) => [c.key, c]) ?? []), [library]);

  const addChart = async (chart: LibraryChartDTO, target: string | null, index?: number) => {
    if (!target) {
      toast('info', tx('Crie um capítulo primeiro.', 'Create a chapter first.'));
      return;
    }
    if (chart.identity && (chart.state === 'resolved' || chart.state === 'manual-unverified')) {
      const next = await exec({ type: 'addSong', tierId: target, identity: chart.identity, description: chart.name, ...(index !== undefined ? { index } : {}) });
      if (next && inCampaign.has(chart.key)) toast('info', tx(`"${chart.name}" já estava na campanha — adicionada de novo (duplicata intencional?).`, `"${chart.name}" was already in the campaign — added again (intentional duplicate?).`));
      return;
    }
    setIdentify({ kind: 'add', chart, tierId: target, ...(index !== undefined ? { index } : {}) });
  };

  const onDrop = async (e: React.DragEvent, target: TierDTO, index?: number) => {
    e.preventDefault();
    e.stopPropagation();
    setDropTier(null);
    setDropBefore(null);
    const chartKey = e.dataTransfer.getData(CHART_MIME);
    const entryId = e.dataTransfer.getData(SONG_MIME);
    if (chartKey) {
      const chart = chartByKey.get(chartKey);
      if (chart) await addChart(chart, target.id, index);
    } else if (entryId) {
      const fromTier = vm.tiers.find((t) => t.songs.some((s) => s.entryId === entryId))!;
      const fromIndex = fromTier.songs.findIndex((s) => s.entryId === entryId);
      let to = index ?? target.songs.length;
      if (fromTier.id === target.id && fromIndex < to) to -= 1;
      if (fromTier.id === target.id && fromIndex === to) return;
      await exec({ type: 'moveSong', entryId, toTierId: target.id, toIndex: to });
    }
  };

  const accepts = (e: React.DragEvent) => e.dataTransfer.types.includes(CHART_MIME) || e.dataTransfer.types.includes(SONG_MIME);

  return (
    <div className="setlist" style={{ flex: 1 }}>
      {/* ---------------------------------------------------- biblioteca */}
      <div className="setlist-col">
        <div className="row" style={{ marginBottom: 10 }}>
          <h3 style={{ fontSize: 16 }}>{tx('Biblioteca', 'Library')}</h3>
          <span className="small muted">{library?.loaded ? tx(`${charts.length} de ${library.charts.length}`, `${charts.length} of ${library.charts.length}`) : ''}</span>
        </div>
        {!library?.loaded ? (
          <div className="panel empty">
            <Icon name="library" size={28} />
            <h3>{tx('Carregue sua biblioteca de músicas', 'Load your song library')}</h3>
            <SongsJsonHint />
            <ImportLibraryButton onLoaded={ctx.setLibrary} />
          </div>
        ) : (
          <>
            {!library.scan.last && (
              <div className="callout info" style={{ marginBottom: 10, alignItems: 'center' }}>
                <Icon name="wand" />
                <div style={{ flex: 1 }} className="small">
                  <b>{tx('Identifique tudo de uma vez:', 'Identify everything at once:')}</b>{' '}
                  {tx('o app lê suas pastas de músicas (sem alterar nada) e descobre a Source de cada chart.', "the app reads your songs folders (without changing anything) and finds each chart's Source.")}
                </div>
                <ScanButton onDone={ctx.setLibrary} label={tx('Escanear', 'Scan')} />
              </div>
            )}
            <div className="search">
              <Icon name="search" size={16} />
              <input className="input" placeholder={tx('Buscar música, artista, álbum…', 'Search song, artist, album…')} value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <div className="row wrap" style={{ marginTop: 8, gap: 6 }}>
              {(
                [
                  ['all', tx('Todos', 'All')],
                  ['resolved', tx('Identificados', 'Identified')],
                  ['needs', tx('Sem Source', 'No Source')],
                ] as const
              ).map(([k, l]) => (
                <button key={k} className={`chip ${filter === k ? 'active' : ''}`} onClick={() => setFilter(k)}>
                  {l}
                </button>
              ))}
              <button className={`chip ${drums ? 'active' : ''}`} onClick={() => setDrums(!drums)}>
                <Icon name="drum" size={14} /> {tx('Bateria', 'Drums')}
              </button>
            </div>
            <div className="lib-list">
              {charts.slice(0, 250).map((c) => (
                <div
                  key={c.key}
                  className={`lib-row ${inCampaign.has(c.key) ? 'in-campaign' : ''}`}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData(CHART_MIME, c.key);
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  title={c.reasons.join(' ')}
                >
                  <div style={{ minWidth: 0 }}>
                    <div className="t">{c.name}</div>
                    <div className="s">
                      {c.artist} · {c.charter}
                    </div>
                    <div className="row" style={{ gap: 6, marginTop: 4 }}>
                      <StatePill state={c.state} />
                      <InstrumentTags chart={c} />
                    </div>
                  </div>
                  <button className="btn sm icon-btn" title={tx('Adicionar ao capítulo selecionado', 'Add to the selected chapter')} onClick={() => void addChart(c, tierId)}>
                    <Icon name="plus" size={15} />
                  </button>
                </div>
              ))}
              {charts.length > 250 && <div className="lib-row small muted">+ {charts.length - 250} — {tx('refine a busca', 'refine the search')}</div>}
              {charts.length === 0 && <div className="empty small">{tx('Nada encontrado.', 'Nothing found.')}</div>}
            </div>
          </>
        )}
      </div>

      {/* ---------------------------------------------------- capítulos */}
      <div className="setlist-col">
        <div className="row" style={{ marginBottom: 10 }}>
          <h3 style={{ fontSize: 16 }}>{tx('Capítulos', 'Chapters')}</h3>
          <span className="small muted">{tx('clique para selecionar · arraste músicas para ordenar', 'click to select · drag songs to reorder')}</span>
          <div className="spacer" />
          <button
            className="btn sm"
            onClick={async () => {
              const next = await exec({ type: 'addTier', name: tx(`Capítulo ${vm.tiers.length + 1}`, `Chapter ${vm.tiers.length + 1}`) });
              if (next) setSelected(next.tiers.at(-1)?.id ?? null);
            }}
          >
            <Icon name="plus" size={14} /> {tx('Capítulo', 'Chapter')}
          </button>
        </div>
        <div className="tiers">
          {vm.tiers.length === 0 && (
            <div className="panel empty">
              <Icon name="flag" size={28} />
              <h3>{tx('Sem capítulos', 'No chapters')}</h3>
              <div>{tx('Uma campanha é dividida em capítulos (tiers) desbloqueados por estrelas.', 'A campaign is split into chapters (tiers) unlocked by stars.')}</div>
              <button className="btn primary" onClick={() => void exec({ type: 'addTier', name: tx('Capítulo 1', 'Chapter 1') })}>
                <Icon name="plus" /> {tx('Criar primeiro capítulo', 'Create first chapter')}
              </button>
            </div>
          )}
          {vm.tiers.map((t, ti) => (
            <div
              key={t.id}
              className={`tier ${tierId === t.id ? 'selected' : ''} ${dropTier === t.id ? 'drop' : ''}`}
              onDragOver={(e) => {
                if (!accepts(e)) return;
                e.preventDefault();
                setDropTier(t.id);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropTier(null);
              }}
              onDrop={(e) => void onDrop(e, t)}
            >
              <div className="tier-head" onClick={() => setSelected(t.id)}>
                <div className="tier-num">{ti + 1}</div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="tier-name">{t.name || tx('Sem nome', 'Untitled')}</div>
                  <div className="tier-sub">
                    <span>{tx(`${t.songs.length} música${t.songs.length === 1 ? '' : 's'}`, `${t.songs.length} song${t.songs.length === 1 ? '' : 's'}`)}</span>
                    <span>
                      <Icon name="star" size={11} /> {t.unlockCriteria ?? '?'} {t.unlockType === 'CompletionCount' ? tx('conclusões', 'completions') : tx('estrelas', 'stars')}
                    </span>
                    {t.venueSize && t.venueSize !== 'NotSpecified' && <span>{tx('Palco', 'Venue')} {t.venueSize}</span>}
                    {t.isBonus && <span className="pill gold">{tx('Bônus', 'Bonus')}</span>}
                    {t.unlockStep === null && <span className="pill err">{tx('inalcançável', 'unreachable')}</span>}
                  </div>
                </div>
                <div className="row" style={{ gap: 2 }} onClick={(e) => e.stopPropagation()}>
                  <button className="btn ghost sm icon-btn" title={tx('Editar capítulo', 'Edit chapter')} onClick={() => setEditTier(t.id)}>
                    <Icon name="edit" size={15} />
                  </button>
                  <button className="btn ghost sm icon-btn" title={tx('Mover para cima', 'Move up')} disabled={ti === 0} onClick={() => void exec({ type: 'moveTier', tierId: t.id, toIndex: ti - 1 })}>
                    <Icon name="up" size={15} />
                  </button>
                  <button
                    className="btn ghost sm icon-btn"
                    title={tx('Mover para baixo', 'Move down')}
                    disabled={ti === vm.tiers.length - 1}
                    onClick={() => void exec({ type: 'moveTier', tierId: t.id, toIndex: ti + 1 })}
                  >
                    <Icon name="down" size={15} />
                  </button>
                  <button className="btn ghost sm icon-btn danger" title={tx('Excluir capítulo', 'Delete chapter')} onClick={() => setDeleteTier(t)}>
                    <Icon name="trash" size={15} />
                  </button>
                </div>
              </div>
              {t.songs.length > 0 ? (
                <div className="songs">
                  {t.songs.map((s, si) => (
                    <div
                      key={s.entryId}
                      className={`song ${dropBefore === s.entryId ? 'drop-before' : ''}`}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData(SONG_MIME, s.entryId);
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onDragOver={(e) => {
                        if (!accepts(e)) return;
                        e.preventDefault();
                        setDropBefore(s.entryId);
                      }}
                      onDragLeave={() => setDropBefore(null)}
                      onDrop={(e) => void onDrop(e, t, si)}
                      title={s.reasons.join(' ')}
                    >
                      <span className="handle">
                        <Icon name="grip" size={14} />
                      </span>
                      <span className="idx">{si + 1}</span>
                      <div style={{ minWidth: 0 }}>
                        <div className="t">{s.title}</div>
                        <div className="a">{describe(s)}</div>
                      </div>
                      <StatePill state={s.state} compact={s.state === 'resolved'} />
                      <div className="actions">
                        <button className="btn ghost sm icon-btn" title={tx('Corrigir identificação', 'Fix identification')} onClick={() => setIdentify({ kind: 'fix', song: s })}>
                          <Icon name="link" size={14} />
                        </button>
                        <button className="btn ghost sm icon-btn danger" title={tx('Remover do capítulo', 'Remove from chapter')} onClick={() => void exec({ type: 'removeSong', entryId: s.entryId })}>
                          <Icon name="x" size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="tier-empty">{tx('Arraste músicas da biblioteca para cá ou use o botão + com este capítulo selecionado.', 'Drag songs from the library here or use the + button with this chapter selected.')}</div>
              )}
            </div>
          ))}
        </div>
      </div>

      {identify && (
        <IdentifyDialog
          mode={identify.kind === 'add' ? { kind: 'add', chart: identify.chart } : { kind: 'fix', song: identify.song }}
          library={library}
          onClose={() => setIdentify(null)}
          onConfirm={async (r) => {
            const cur = identify;
            setIdentify(null);
            if (cur.kind === 'add') {
              await exec({
                type: 'addSong',
                tierId: cur.tierId,
                identity: r.identity,
                ...(r.description ? { description: r.description } : {}),
                ...(cur.index !== undefined ? { index: cur.index } : {}),
                ...(r.rememberForChart ? { rememberForChart: r.rememberForChart } : {}),
              });
            } else {
              await exec({ type: 'setSongIdentity', entryId: cur.song.entryId, identity: r.identity, ...(r.rememberForChart ? { rememberForChart: r.rememberForChart } : {}) });
            }
          }}
        />
      )}
      {editTier && <TierDialog ctx={ctx} tierId={editTier} onClose={() => setEditTier(null)} />}
      {deleteTier && (
        <Modal
          title={tx('Excluir capítulo', 'Delete chapter')}
          icon="trash"
          onClose={() => setDeleteTier(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setDeleteTier(null)}>
                {tx('Cancelar', 'Cancel')}
              </button>
              <button
                className="btn primary"
                onClick={async () => {
                  const t = deleteTier;
                  setDeleteTier(null);
                  await exec({ type: 'removeTier', tierId: t.id });
                }}
              >
                {tx('Excluir', 'Delete')}
              </button>
            </>
          }
        >
          {tx('Excluir', 'Delete')} <b>{deleteTier.name}</b>
          {deleteTier.songs.length > 0 ? tx(` e as ${deleteTier.songs.length} músicas dele`, ` and its ${deleteTier.songs.length} songs`) : ''}?{' '}
          {tx(
            'Dá para desfazer com Ctrl+Z. Se esta campanha já foi jogada, o progresso desse capítulo deixa de aparecer.',
            'You can undo it with Ctrl+Z. If this campaign has already been played, the progress of this chapter will no longer show.',
          )}
        </Modal>
      )}
    </div>
  );
}

function TierDialog({ ctx, tierId, onClose }: { ctx: EditorCtx; tierId: string; onClose: () => void }) {
  const t = ctx.vm.tiers.find((x) => x.id === tierId);
  if (!t) return null;
  const set = (fields: Record<string, string | number | boolean | null>) => void ctx.exec({ type: 'setTier', tierId, fields });
  const e = ctx.vm.enums;
  return (
    <Modal wide title={tx(`Capítulo ${t.index + 1}`, `Chapter ${t.index + 1}`)} icon="flag" onClose={onClose} footer={<button className="btn primary" onClick={onClose}>{tx('Concluir', 'Done')}</button>}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 18px' }}>
        <div>
          <Field label={tx('Nome', 'Name')}>
            <CommitInput value={t.name} onCommit={(v) => set({ Name: v })} />
          </Field>
          <Field label={tx('Descrição', 'Description')}>
            <CommitInput multiline value={t.description} onCommit={(v) => set({ Description: v || null })} />
          </Field>
          <Field label={tx('Texto de desbloqueio', 'Unlock text')} hint={tx('Mostrado quando o capítulo é liberado (verificado no piloto).', 'Shown when the chapter unlocks (verified in the pilot).')}>
            <CommitInput multiline value={t.customUnlockText} onCommit={(v) => set({ CustomUnlockText: v || null })} />
          </Field>
          <Field label={tx('Texto de conclusão', 'Completion text')} hint={tx('CompletionBonusText — exibição independente ainda não confirmada.', 'CompletionBonusText — standalone display not yet confirmed.')}>
            <CommitInput multiline value={t.completionBonusText} onCommit={(v) => set({ CompletionBonusText: v || null })} />
          </Field>
        </div>
        <div>
          <Field label={tx('Desbloqueio', 'Unlock')}>
            <div className="row">
              <select className="select" value={t.unlockType ?? ''} onChange={(ev) => set({ UnlockType: ev.target.value })}>
                {e.UnlockType.map((v) => (
                  <option key={v} value={v}>
                    {v === 'StarCount' ? tx('Estrelas (StarCount)', 'Stars (StarCount)') : tx('Conclusões (CompletionCount)', 'Completions (CompletionCount)')}
                  </option>
                ))}
              </select>
              <CommitInput type="number" min={0} value={String(t.unlockCriteria ?? 0)} onCommit={(v) => set({ UnlockCriteria: Math.max(0, Math.floor(Number(v) || 0)) })} />
            </div>
          </Field>
          <Field label={tx('Tamanho do palco (VenueSize)', 'Venue size (VenueSize)')}>
            <select className="select" value={t.venueSize ?? ''} onChange={(ev) => set({ VenueSize: ev.target.value })}>
              {e.VenueSize.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label={tx('Modo de conclusão', 'Completion mode')}
            hint={t.completionMode !== 'SingleSong' ? tx('⚠ Playlists não foram validadas in-game; o piloto usa SingleSong.', '⚠ Playlists have not been validated in-game; the pilot uses SingleSong.') : tx('SingleSong: cada música é jogada individualmente.', 'SingleSong: each song is played individually.')}
          >
            <select className="select" value={t.completionMode ?? ''} onChange={(ev) => set({ CompletionMode: ev.target.value })}>
              {e.CompletionMode.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <Field label={tx('Recompensa de conclusão', 'Completion reward')} hint={t.completionBonus !== 'None' ? tx('⚠ Recompensas de mídia não foram demonstradas na build observada.', '⚠ Media rewards were not demonstrated in the observed build.') : undefined}>
            <select className="select" value={t.completionBonus ?? ''} onChange={(ev) => set({ CompletionBonus: ev.target.value })}>
              {e.CompletionBonus.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <label className="checkbox">
            <input type="checkbox" checked={t.isBonus} onChange={(ev) => set({ IsBonus: ev.target.checked })} /> {tx('Capítulo bônus (IsBonus)', 'Bonus chapter (IsBonus)')}
          </label>
          {(t.venueHint || t.backgroundImage || t.mediaFilename) && (
            <div className="callout warn" style={{ marginTop: 14 }}>
              <Icon name="info" />
              <div className="small">
                {tx('Campos preservados sem edição (efeito não verificado):', 'Fields preserved without editing (effect not verified):')} {t.venueHint && <>VenueHint “{t.venueHint}” </>}
                {t.backgroundImage && <>BackgroundImage “{t.backgroundImage}” </>}
                {t.mediaFilename && <>MediaFilename “{t.mediaFilename}”</>}
              </div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
