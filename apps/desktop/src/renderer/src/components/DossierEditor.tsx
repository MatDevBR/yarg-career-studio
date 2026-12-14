/** Visualização e edição estruturada do contexto de uma banda (dossiê). */
import { useEffect, useState } from 'react';
import type { BandDossier } from '@ycs/services';
import type { Confidence, DossierContent, DossierEra } from '@ycs/core';
import { Icon } from './Icon';
import { fmtDate } from './ui';
import { CONFIDENCE_LABEL, ConfidencePill, SourceLink } from './ai';
import { tx } from '../i18n';

const MODE_LABEL = {
  fast: tx('Rápido', 'Fast'),
  smart: tx('Inteligente', 'Smart'),
  deep: tx('Aprofundado', 'Deep'),
  manual: tx('Manual', 'Manual'),
  chat: tx('Chatbot (copiar e colar)', 'Chatbot (copy and paste)'),
};

const list = (v: string[]) => v.join(', ');
const unlist = (v: string) =>
  v
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

function contentOf(d: BandDossier): DossierContent {
  return { overview: d.overview, eras: d.eras, discography: d.discography, aesthetics: d.aesthetics, recurringThemes: d.recurringThemes, milestones: d.milestones, notes: d.notes };
}

export function DossierMetaLine({ d }: { d: BandDossier }) {
  const m = d.meta;
  return (
    <div className="row small muted" style={{ gap: 10, flexWrap: 'wrap' }}>
      <span className="pill info">{MODE_LABEL[m.mode]}</span>
      {m.userEdited && <span className="pill warn">{tx('editado por você', 'edited by you')}</span>}
      {m.mode === 'chat' ? (
        m.sourcesUnverified ? <span className="pill warn">{tx('links não conferidos', 'links not checked')}</span> : <span className="pill">{tx('sem fontes', 'no sources')}</span>
      ) : m.webSearchUsed ? (
        <span className="pill ok">{tx(`com pesquisa web (${m.webSearches})`, `with web search (${m.webSearches})`)}</span>
      ) : (
        m.mode !== 'manual' && <span className="pill">{tx('conhecimento do modelo', 'model knowledge')}</span>
      )}
      {m.model && (
        <span>
          {m.provider === 'chat' ? m.model : (
            <>
              {m.provider} · <span className="mono">{m.model}</span>
            </>
          )}
        </span>
      )}
      <span>{tx(`atualizado ${fmtDate(m.updatedAt)}`, `updated ${fmtDate(m.updatedAt)}`)}</span>
    </div>
  );
}

export function DossierEditor(props: { dossier: BandDossier; onSave: (content: DossierContent) => Promise<void> | void; compact?: boolean }) {
  const [c, setC] = useState<DossierContent>(() => contentOf(props.dossier));
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    setC(contentOf(props.dossier));
    setDirty(false);
  }, [props.dossier]);
  const d = props.dossier;
  const set = (patch: Partial<DossierContent>) => {
    setC((x) => ({ ...x, ...patch }));
    setDirty(true);
  };
  const setEra = (i: number, patch: Partial<DossierEra>) => set({ eras: c.eras.map((e, k) => (k === i ? { ...e, ...patch } : e)) });
  const srcById = new Map(d.sources.map((s) => [s.id, s]));

  return (
    <div className="dossier">
      <DossierMetaLine d={d} />
      {d.meta.warnings.length > 0 && (
        <div className="callout warn" style={{ marginTop: 10 }}>
          <Icon name="alert" />
          <div>{d.meta.warnings.join(' ')}</div>
        </div>
      )}

      <div className="field" style={{ marginTop: 14 }}>
        <label>{tx('Visão geral', 'Overview')}</label>
        <textarea className="textarea" value={c.overview} onChange={(e) => set({ overview: e.target.value })} rows={3} />
      </div>

      <div className="section-title" style={{ marginTop: 14 }}>
        {tx('Eras', 'Eras')} ({c.eras.length})
      </div>
      <div className="eras">
        {c.eras.map((e, i) => (
          <div key={i} className={`era conf-${e.confidence}`}>
            <div className="row" style={{ gap: 8 }}>
              <input className="input era-name" value={e.name} onChange={(ev) => setEra(i, { name: ev.target.value })} placeholder={tx('Nome da era', 'Era name')} />
              <input className="input" style={{ width: 110 }} value={e.years} onChange={(ev) => setEra(i, { years: ev.target.value })} placeholder={tx('anos', 'years')} />
              <select className="input" style={{ width: 140 }} value={e.confidence} onChange={(ev) => setEra(i, { confidence: ev.target.value as Confidence })}>
                {(['confirmed', 'uncertain', 'unknown'] as const).map((k) => (
                  <option key={k} value={k}>
                    {CONFIDENCE_LABEL[k]}
                  </option>
                ))}
              </select>
              <button className="btn ghost icon-btn" title={tx('Remover era', 'Remove era')} onClick={() => set({ eras: c.eras.filter((_, k) => k !== i) })}>
                <Icon name="trash" size={15} />
              </button>
            </div>
            <div className="era-grid">
              <label>{tx('Álbuns', 'Albums')}</label>
              <input className="input" value={list(e.albums)} onChange={(ev) => setEra(i, { albums: unlist(ev.target.value) })} />
              <label>{tx('Resumo', 'Summary')}</label>
              <textarea className="textarea" rows={2} value={e.summary} onChange={(ev) => setEra(i, { summary: ev.target.value })} />
              {!props.compact && (
                <>
                  <label>{tx('Clima', 'Mood')}</label>
                  <input className="input" value={e.mood} onChange={(ev) => setEra(i, { mood: ev.target.value })} />
                  <label>{tx('Cores', 'Colors')}</label>
                  <input className="input" value={list(e.palette)} onChange={(ev) => setEra(i, { palette: unlist(ev.target.value) })} />
                  <label>{tx('Imagens', 'Imagery')}</label>
                  <input className="input" value={list(e.imagery)} onChange={(ev) => setEra(i, { imagery: unlist(ev.target.value) })} />
                  <label>{tx('Temas', 'Themes')}</label>
                  <input className="input" value={list(e.themes)} onChange={(ev) => setEra(i, { themes: unlist(ev.target.value) })} />
                </>
              )}
            </div>
            {e.sourceIds.length > 0 && (
              <div className="small muted" style={{ marginTop: 4 }}>
                {tx('Fontes', 'Sources')}: {e.sourceIds.map((id) => srcById.get(id)).filter(Boolean).map((s) => <SourceLink key={s!.id} url={s!.url} title={s!.id} />)}
              </div>
            )}
          </div>
        ))}
        <button
          className="btn sm"
          onClick={() => set({ eras: [...c.eras, { name: tx('Nova era', 'New era'), years: '', albums: [], summary: '', mood: '', palette: [], imagery: [], themes: [], confidence: 'confirmed', sourceIds: [] }] })}
        >
          <Icon name="plus" size={14} /> {tx('Adicionar era', 'Add era')}
        </button>
      </div>

      {!props.compact && (
        <>
          <div className="field" style={{ marginTop: 14 }}>
            <label>{tx('Estética geral', 'Overall aesthetics')}</label>
            <textarea className="textarea" rows={2} value={c.aesthetics} onChange={(e) => set({ aesthetics: e.target.value })} />
          </div>
          <div className="field">
            <label>{tx('Temas recorrentes (separados por vírgula)', 'Recurring themes (comma-separated)')}</label>
            <input className="input" value={list(c.recurringThemes)} onChange={(e) => set({ recurringThemes: unlist(e.target.value) })} />
          </div>
          {c.discography.length > 0 && (
            <>
              <div className="section-title">{tx('Discografia', 'Discography')}</div>
              <div className="panel">
                {c.discography.map((a, i) => (
                  <div className="issue" key={i} style={{ gridTemplateColumns: '1fr 80px 1fr auto' }}>
                    <span>{a.title}</span>
                    <span className="muted">{a.year}</span>
                    <span className="muted small">{a.era}</span>
                    <ConfidencePill c={a.confidence} />
                  </div>
                ))}
              </div>
            </>
          )}
          {c.milestones.length > 0 && (
            <>
              <div className="section-title">{tx('Marcos', 'Milestones')}</div>
              <div className="panel">
                {c.milestones.map((m, i) => (
                  <div className="issue" key={i} style={{ gridTemplateColumns: '60px 1fr auto auto' }}>
                    <span className="muted">{m.year}</span>
                    <span>{m.text}</span>
                    <span className="small">{m.sourceIds.map((id) => srcById.get(id)).filter(Boolean).map((s) => <SourceLink key={s!.id} url={s!.url} title={s!.id} />)}</span>
                    <ConfidencePill c={m.confidence} />
                  </div>
                ))}
              </div>
            </>
          )}
          <div className="field" style={{ marginTop: 14 }}>
            <label>{tx('Notas (suas observações também entram no contexto)', 'Notes (your remarks also go into the context)')}</label>
            <textarea className="textarea" rows={2} value={c.notes} onChange={(e) => set({ notes: e.target.value })} />
          </div>
          {d.sources.length > 0 && (
            <>
              <div className="section-title">{tx('Fontes consultadas', 'Sources consulted')} ({d.sources.length})</div>
              {d.meta.sourcesUnverified && (
                <div className="callout warn" style={{ marginBottom: 8 }}>
                  <Icon name="alert" />
                  <div>{tx('Links informados pelo chatbot: o app não conseguiu conferi-los. Abra e confira antes de confiar no que eles sustentam.', 'Links provided by the chatbot: the app could not check them. Open and check them before trusting what they support.')}</div>
                </div>
              )}
              <div className="panel panel-pad sources">
                {d.sources.map((s) => (
                  <div key={s.id} className="small">
                    <span className="mono muted">{s.id}</span> <SourceLink url={s.url} title={s.title} />
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}

      <div className="row" style={{ marginTop: 14, gap: 8 }}>
        <button className="btn primary" disabled={!dirty} onClick={() => void Promise.resolve(props.onSave(c)).then(() => setDirty(false))}>
          <Icon name="check" size={15} /> {tx('Salvar edições', 'Save edits')}
        </button>
        {dirty && (
          <button className="btn ghost" onClick={() => (setC(contentOf(d)), setDirty(false))}>
            {tx('Descartar', 'Discard')}
          </button>
        )}
      </div>
    </div>
  );
}
