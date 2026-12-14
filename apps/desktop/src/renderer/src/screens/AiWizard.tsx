/**
 * Assistente "Criar com IA": artista → músicas → contexto → opções → revisão → arte.
 * A IA propõe; o app valida (no main) e o usuário revisa tudo antes de criar o projeto.
 */
import { useEffect, useMemo, useState } from 'react';
import type { AiStatusDTO, ArtistChartDTO, ArtistSummary, BandDossier, CampaignPlan, EstimateDTO, PlanDraftDTO, PlanIssue, ProjectVM } from '@ycs/services';
import { api } from '../api';
import { Icon } from '../components/Icon';
import { Field, StatePill, normalize, useAction } from '../components/ui';
import { EstimateBox, JobBar, fmtUsd, useAiJob } from '../components/ai';
import { DossierEditor, DossierMetaLine } from '../components/DossierEditor';
import { ArtPicker } from '../components/ArtPicker';
import { DossierGenerator, type Via } from './Contexts';
import { ChatRoundTrip } from '../components/ChatRoundTrip';
import { tx } from '../i18n';

const STEPS = [
  tx('Artista', 'Artist'),
  tx('Músicas', 'Songs'),
  tx('Contexto', 'Context'),
  tx('Opções', 'Options'),
  tx('Revisão', 'Review'),
  tx('Arte', 'Art'),
];
const VENUES = ['Starter', 'Small', 'Medium', 'Large', 'Epic'] as const;
const VENUE_LABEL: Record<string, string> = {
  Starter: tx('Inicial', 'Starter'),
  Small: tx('Pequeno', 'Small'),
  Medium: tx('Médio', 'Medium'),
  Large: tx('Grande', 'Large'),
  Epic: tx('Épico', 'Epic'),
};
const STARS = [3, 3.5, 4, 4.5];

export function AiWizard(props: { onOpenProject: (id: string) => void; refresh: () => Promise<void> }) {
  const run = useAction();
  const [status, setStatus] = useState<AiStatusDTO | null>(null);
  const [step, setStep] = useState(0);
  const [artists, setArtists] = useState<ArtistSummary[]>([]);
  const [q, setQ] = useState('');
  const [artist, setArtist] = useState<string | null>(null);
  const [charts, setCharts] = useState<ArtistChartDTO[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dossier, setDossier] = useState<BandDossier | null>(null);
  const [useDossier, setUseDossier] = useState(true);
  const [chapters, setChapters] = useState<'auto' | number>('auto');
  const [encore, setEncore] = useState(true);
  const [stars, setStars] = useState(3.5);
  const [instructions, setInstructions] = useState('');
  const [est, setEst] = useState<EstimateDTO | null>(null);
  const [confirmOver, setConfirmOver] = useState(false);
  const [draft, setDraft] = useState<PlanDraftDTO | null>(null);
  const [plan, setPlan] = useState<CampaignPlan | null>(null);
  const [issues, setIssues] = useState<PlanIssue[]>([]);
  const [project, setProject] = useState<ProjectVM | null>(null);
  /** Como gerar o plano: chatbot externo (copiar e colar, sem API) ou API com chave própria. */
  const [via, setVia] = useState<Via>('chat');
  const { job, start, cancel, busy } = useAiJob();

  useEffect(() => {
    void run(async () => {
      const st = await api.ai.status();
      setStatus(st);
      setVia(st.ready.text ? 'api' : 'chat');
      setArtists(await api.ai.artists());
    });
  }, [run]);

  const pickArtist = async (a: string) => {
    const list = await run(() => api.ai.artistCharts(a));
    if (!list) return;
    setArtist(a);
    setCharts(list);
    setSelected(new Set(list.filter((c) => c.selected).map((c) => c.chartKey)));
    const d = await api.ai.getDossier(a);
    setDossier(d);
    setUseDossier(!!d);
    setDraft(null);
    setPlan(null);
    setProject(null);
    setStep(1);
  };

  const input = useMemo(
    () => (artist ? { artist, chartKeys: [...selected], useDossier: useDossier && !!dossier, chapters, encore, instructions } : null),
    [artist, selected, useDossier, dossier, chapters, encore, instructions],
  );

  useEffect(() => {
    if (step !== 3 || !input || !status?.ready.text || via !== 'api') return;
    setEst(null);
    setConfirmOver(false);
    const t = setTimeout(() => void api.ai.estimatePlan(input).then(setEst, () => setEst(null)), 250);
    return () => clearTimeout(t);
  }, [step, input, status, via]);

  // Revalida no main a cada edição do plano (a fonte de verdade das músicas fica lá).
  useEffect(() => {
    if (!draft || !plan) return;
    const t = setTimeout(() => void api.ai.validateDraft(draft.draftId, plan).then(setIssues, () => {}), 300);
    return () => clearTimeout(t);
  }, [draft, plan]);

  const generatePlan = async () => {
    if (!input) return;
    const d = await start(tx('Enviando para a IA…', 'Sending to the AI…'), (jobId) => api.ai.planCampaign(jobId, input, confirmOver));
    if (d) {
      setDraft(d);
      setPlan(d.plan);
      setIssues(d.issues);
      setStep(4);
    }
  };

  const showDraft = (d: PlanDraftDTO) => {
    setDraft(d);
    setPlan(d.plan);
    setIssues(d.issues);
    setStep(4);
  };

  const create = async () => {
    if (!draft || !plan) return;
    const vm = await run(() => api.ai.createFromDraft(draft.draftId, plan, stars), tx('Campanha criada! Agora escolha a arte.', 'Campaign created! Now choose the art.'));
    if (vm) {
      setProject(vm);
      await props.refresh();
      setStep(5);
    }
  };

  if (!status) return <div className="loading">{tx('Carregando…', 'Loading…')}</div>;

  const chartByRef = new Map(draft?.charts.map((c) => [c.ref, c]) ?? []);
  const errors = issues.filter((i) => i.severity === 'error');

  return (
    <div className="page wizard">
      <div className="page-head">
        <div>
          <h1>
            <Icon name="wand" /> {tx('Criar com IA', 'Create with AI')}
          </h1>
          <p>{tx('A IA monta a campanha a partir das músicas que você tem — pelo chatbot que você já usa (copiar e colar, sem API) ou pela sua chave de API. Você revisa e ajusta tudo antes de criar.', 'The AI builds the campaign from the songs you have — through the chatbot you already use (copy and paste, no API) or with your API key. You review and adjust everything before creating it.')}</p>
        </div>
      </div>

      <div className="steps">
        {STEPS.map((s, i) => (
          <button key={s} className={`step ${i === step ? 'active' : ''} ${i < step ? 'done' : ''}`} disabled={busy || i > maxStep(artist, draft, project) || (project !== null && i < 5)} onClick={() => setStep(i)}>
            <span className="step-n">{i < step ? <Icon name="check" size={12} /> : i + 1}</span>
            {s}
          </button>
        ))}
      </div>

      {step === 0 && (
        <div className="panel panel-pad">
          <div className="search" style={{ marginBottom: 12 }}>
            <Icon name="search" size={16} />
            <input className="input" autoFocus placeholder={tx('Buscar artista na sua biblioteca…', 'Search an artist in your library…')} value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {artists.length === 0 && <div className="muted">{tx('Importe o songs.json na Biblioteca primeiro.', 'Import songs.json in the Library first.')}</div>}
          <div className="artist-grid">
            {artists
              .filter((a) => !q || normalize(a.artist).includes(normalize(q)))
              .slice(0, 60)
              .map((a) => (
                <button key={a.key} className={`artist-card ${artist === a.artist ? 'active' : ''}`} onClick={() => void pickArtist(a.artist)}>
                  <b>{a.artist}</b>
                  <span className="small muted">
                    {a.charts} charts{a.collabs > 0 ? tx(` · +${a.collabs} colaboração(ões)`, ` · +${a.collabs} collaboration(s)`) : ''}
                  </span>
                </button>
              ))}
          </div>
        </div>
      )}

      {step === 1 && artist && (
        <SongsStep charts={charts} selected={selected} setSelected={setSelected} onNext={() => setStep(2)} />
      )}

      {step === 2 && artist && (
        <div>
          {dossier ? (
            <div className="panel panel-pad" style={{ marginBottom: 14 }}>
              <label className="checkbox">
                <input type="checkbox" checked={useDossier} onChange={(e) => setUseDossier(e.target.checked)} />
                <b>{tx(`Usar o contexto salvo de ${dossier.artist}`, `Use the saved context for ${dossier.artist}`)}</b>
              </label>
              <div style={{ marginTop: 8 }}>
                <DossierMetaLine d={dossier} />
              </div>
            </div>
          ) : (
            <div className="callout info" style={{ marginBottom: 14 }}>
              <Icon name="info" />
              <div>
                {tx(
                  `Ainda não há contexto salvo para ${artist}. Gere com IA, escreva à mão em “Contextos”, ou siga sem contexto (a IA usa só o que já sabe).`,
                  `There is no saved context for ${artist} yet. Generate it with AI, write it yourself in “Band contexts”, or go on without context (the AI uses only what it already knows).`,
                )}
              </div>
            </div>
          )}
          <DossierGenerator
            artist={artist}
            hasDossier={!!dossier}
            defaultMode={status.settings.contextMode}
            aiReady={status.ready.text}
            onDone={(d) => {
              setDossier(d);
              setUseDossier(true);
            }}
          />
          {dossier && (
            <div className="panel panel-pad" style={{ marginTop: 14 }}>
              <DossierEditor
                compact
                dossier={dossier}
                onSave={async (content) => {
                  const d = await run(() => api.ai.saveDossier({ artist: dossier.artist, content }), tx('Contexto salvo.', 'Context saved.'));
                  if (d) setDossier(d);
                }}
              />
            </div>
          )}
          <div className="row" style={{ marginTop: 16 }}>
            <span className="spacer" />
            <button className="btn primary" disabled={busy} onClick={() => setStep(3)}>
              {tx('Continuar', 'Continue')} <Icon name="next" size={14} />
            </button>
          </div>
        </div>
      )}

      {step === 3 && artist && (
        <div className="panel panel-pad ai-form">
          <Field label={tx('Capítulos', 'Chapters')}>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <button className={`chip ${chapters === 'auto' ? 'active' : ''}`} onClick={() => setChapters('auto')}>
                {tx('Automático (por era)', 'Automatic (by era)')}
              </button>
              {[3, 4, 5, 6, 7, 8].map((n) => (
                <button key={n} className={`chip ${chapters === n ? 'active' : ''}`} onClick={() => setChapters(n)}>
                  {n}
                </button>
              ))}
            </div>
          </Field>
          <label className="checkbox" style={{ margin: '4px 0 14px' }}>
            <input type="checkbox" checked={encore} onChange={(e) => setEncore(e.target.checked)} />
            {tx('Terminar com um capítulo bônus de encore', 'End with a bonus encore chapter')}
          </label>
          <Field label={tx('Dificuldade da progressão', 'Progression difficulty')} hint={tx('Estrelas exigidas para liberar cada capítulo: média por música dos capítulos anteriores. Calculado pelo app, não pela IA.', 'Stars required to unlock each chapter: average per song of the previous chapters. Computed by the app, not by the AI.')}>
            <div className="row" style={{ gap: 6 }}>
              {STARS.map((s) => (
                <button key={s} className={`chip ${stars === s ? 'active' : ''}`} onClick={() => setStars(s)}>
                  {tx(String(s).replace('.', ','), String(s))}★{' '}
                  {s === 3 ? tx('tranquila', 'easy') : s === 3.5 ? tx('equilibrada', 'balanced') : s === 4 ? tx('desafiadora', 'challenging') : tx('difícil', 'hard')}
                </button>
              ))}
            </div>
          </Field>
          <Field label={tx('Instruções extras (opcional)', 'Extra instructions (optional)')} hint={tx('Ex.: "títulos em inglês", "foque na fase nu metal", "Meteora deve ser o clímax".', 'E.g.: "titles in Portuguese", "focus on the nu metal phase", "Meteora should be the climax".')}>
            <textarea className="textarea" rows={3} value={instructions} maxLength={2000} onChange={(e) => setInstructions(e.target.value)} />
          </Field>
          <Field label={tx('Como gerar', 'How to generate')}>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <button className={`chip ${via === 'chat' ? 'active' : ''}`} onClick={() => setVia('chat')} disabled={busy}>
                {tx('Chatbot (copiar e colar, sem API)', 'Chatbot (copy and paste, no API)')}
              </button>
              <button className={`chip ${via === 'api' ? 'active' : ''}`} onClick={() => setVia('api')} disabled={busy || !status.ready.text} title={status.ready.text ? '' : tx('Configure uma chave de API nas Configurações', 'Set up an API key in Settings')}>
                {tx('Pela API', 'Via the API')}
              </button>
            </div>
          </Field>
          <div className="small muted" style={{ marginBottom: 8 }}>
            {tx(`${selected.size} música(s)`, `${selected.size} song(s)`)} · {useDossier && dossier ? tx('com contexto salvo', 'with saved context') : tx('sem contexto salvo', 'without saved context')}
          </div>
          {via === 'chat' && input ? (
            <ChatRoundTrip
              what={tx('da campanha', 'for the campaign')}
              promptKey={JSON.stringify(input)}
              getPrompt={() => api.ai.chatPlanPrompt(input)}
              importLabel={tx('Revisar campanha', 'Review campaign')}
              onImport={async (text) => showDraft(await api.ai.draftFromChat(input, text))}
            >
              <div className="small muted" style={{ marginTop: 6 }}>
                {tx('Se mudar as opções acima, copie o prompt de novo. Respostas longas às vezes vêm cortadas: se o app avisar, peça "continue" ao chatbot.', 'If you change the options above, copy the prompt again. Long answers sometimes get cut off: if the app warns you, ask the chatbot to "continue".')}
              </div>
            </ChatRoundTrip>
          ) : (
            <>
              <EstimateBox est={est} loading={!est} confirmOver={confirmOver} setConfirmOver={setConfirmOver} />
              <JobBar job={job} onCancel={cancel} />
              <div className="row" style={{ marginTop: 14 }}>
                <span className="spacer" />
                <button className="btn primary lg" disabled={busy || !est || (est.overBudget && !confirmOver)} onClick={() => void generatePlan()}>
                  <Icon name="wand" /> {tx('Gerar campanha', 'Generate campaign')}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {step === 4 && draft && plan && (
        <div>
          <div className="callout info" style={{ marginBottom: 14 }}>
            <Icon name="info" />
            <div>
              {tx('Revise e edite à vontade. Nada foi criado ainda.', 'Review and edit freely. Nothing has been created yet.')}{' '}
              {draft.usage.provider === 'chat' ? (
                <>{tx('Gerado por um chatbot externo (copiar e colar) — sem custo de API.', 'Generated by an external chatbot (copy and paste) — no API cost.')}</>
              ) : (
                <>
                  {tx('Gerado por', 'Generated by')} <span className="mono">{draft.usage.model}</span> · {draft.usage.inputTokens + draft.usage.outputTokens} tokens ·{' '}
                  {tx('custo', 'cost')} {fmtUsd(draft.usage.usd)}.
                </>
              )}
            </div>
          </div>
          <div className="panel panel-pad ai-form">
            <Field label={tx('Título', 'Title')}>
              <input className="input" value={plan.title} onChange={(e) => setPlan({ ...plan, title: e.target.value })} />
            </Field>
            <Field label={tx('Descrição', 'Description')}>
              <textarea className="textarea" rows={2} value={plan.description} onChange={(e) => setPlan({ ...plan, description: e.target.value })} />
            </Field>
          </div>
          <div className="plan-tiers">
            {plan.tiers.map((t, i) => {
              const before = plan.tiers.slice(0, i).reduce((n, x) => n + x.songs.length, 0);
              const req = i === 0 ? 0 : Math.min(Math.round(stars * before), before * 5);
              const setTier = (patch: Partial<typeof t>) => setPlan({ ...plan, tiers: plan.tiers.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
              return (
                <div key={i} className={`plan-tier ${t.isBonus ? 'bonus' : ''}`}>
                  <div className="row" style={{ gap: 8 }}>
                    <span className="tier-num">{i + 1}</span>
                    <input className="input tier-name-input" value={t.name} onChange={(e) => setTier({ name: e.target.value })} />
                    <select className="input" style={{ width: 120 }} value={t.venueSize} onChange={(e) => setTier({ venueSize: e.target.value })}>
                      {VENUES.map((v) => (
                        <option key={v} value={v}>
                          {tx('Palco', 'Venue')} {VENUE_LABEL[v]}
                        </option>
                      ))}
                    </select>
                    <span className="pill" title={tx('Estrelas necessárias (calculado)', 'Stars required (computed)')}>
                      <Icon name="star" size={12} /> {req}
                    </span>
                    {t.isBonus && <span className="pill info">{tx('bônus', 'bonus')}</span>}
                  </div>
                  <div className="plan-tier-grid">
                    <label>{tx('Descrição', 'Description')}</label>
                    <textarea className="textarea" rows={2} value={t.description} onChange={(e) => setTier({ description: e.target.value })} />
                    {i > 0 && (
                      <>
                        <label>{tx('Ao liberar', 'On unlock')}</label>
                        <input className="input" value={t.unlockText} onChange={(e) => setTier({ unlockText: e.target.value })} />
                      </>
                    )}
                    <label>{tx('Ao concluir', 'On completion')}</label>
                    <input className="input" value={t.completionText} onChange={(e) => setTier({ completionText: e.target.value })} />
                  </div>
                  <ol className="plan-songs">
                    {t.songs.map((ref, j) => {
                      const c = chartByRef.get(ref);
                      return (
                        <li key={ref + j} className={c ? '' : 'bad'}>
                          <span>{c ? c.title : tx(`${ref} (inválida)`, `${ref} (invalid)`)}</span>
                          <span className="small muted">{c?.album ?? ''}</span>
                          <select
                            className="input sm"
                            title={tx('Mover para outro capítulo', 'Move to another chapter')}
                            value={i}
                            onChange={(e) => {
                              const to = Number(e.target.value);
                              const tiers = plan.tiers.map((x, k) => ({ ...x, songs: k === i ? x.songs.filter((_, jj) => jj !== j) : x.songs }));
                              tiers[to] = { ...tiers[to]!, songs: [...tiers[to]!.songs, ref] };
                              setPlan({ ...plan, tiers });
                            }}
                          >
                            {plan.tiers.map((x, k) => (
                              <option key={k} value={k}>
                                {tx('Cap.', 'Ch.')} {k + 1}
                              </option>
                            ))}
                          </select>
                        </li>
                      );
                    })}
                  </ol>
                  {t.rationale && <div className="small muted rationale">{tx('Por quê', 'Why')}: {t.rationale}</div>}
                </div>
              );
            })}
          </div>
          {issues.length > 0 && (
            <div className="panel" style={{ marginTop: 14 }}>
              {issues.map((i, k) => (
                <div className="issue" key={k}>
                  <Icon name="alert" size={16} />
                  <div style={{ color: i.severity === 'error' ? 'var(--err)' : 'var(--warn)' }}>{i.message}</div>
                  <span />
                </div>
              ))}
            </div>
          )}
          <div className="row" style={{ marginTop: 16, gap: 8 }}>
            <button className="btn" disabled={busy} onClick={() => setStep(3)}>
              <Icon name="back" size={14} /> {tx('Ajustar opções e gerar de novo', 'Adjust options and generate again')}
            </button>
            <span className="spacer" />
            <button className="btn primary lg" disabled={errors.length > 0} onClick={() => void create()}>
              <Icon name="check" /> {tx('Criar campanha', 'Create campaign')}
            </button>
          </div>
        </div>
      )}

      {step === 5 && project && plan && (
        <div>
          <div className="callout ok" style={{ marginBottom: 14 }}>
            <Icon name="check" />
            <div>
              <strong>{project.summary.name}</strong>{' '}
              {tx(
                `está na estante com ${project.summary.tierCount} capítulos e ${project.summary.songCount} músicas. Agora escolha a arte de fundo (ou pule e faça depois na Visão geral).`,
                `is on the shelf with ${project.summary.tierCount} chapters and ${project.summary.songCount} songs. Now choose the background art (or skip it and do it later in Overview).`,
              )}
            </div>
          </div>
          <ArtPicker projectId={project.summary.id} currentBackground={project.summary.backgroundUrl} prompts={plan.artPrompts} imageReady={status.ready.image} onChanged={setProject} />
          <div className="row" style={{ marginTop: 18 }}>
            <span className="spacer" />
            <button className="btn primary lg" onClick={() => props.onOpenProject(project.summary.id)}>
              {tx('Abrir no editor', 'Open in the editor')} <Icon name="next" size={14} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function maxStep(artist: string | null, draft: PlanDraftDTO | null, project: ProjectVM | null): number {
  if (project) return 5;
  if (draft) return 4;
  if (artist) return 3;
  return 0;
}

function SongsStep(props: { charts: ArtistChartDTO[]; selected: Set<string>; setSelected: (s: Set<string>) => void; onNext: () => void }) {
  const { charts, selected } = props;
  const byRef = new Map(charts.map((c) => [c.ref, c]));
  const toggle = (c: ArtistChartDTO) => {
    const next = new Set(selected);
    if (next.has(c.chartKey)) next.delete(c.chartKey);
    else {
      // Só uma versão por título.
      const group = charts.filter((x) => (x.duplicateOf ?? x.ref) === (c.duplicateOf ?? c.ref));
      for (const g of group) next.delete(g.chartKey);
      next.add(c.chartKey);
    }
    props.setSelected(next);
  };
  const usable = (c: ArtistChartDTO) => c.state === 'resolved' || c.state === 'manual-unverified';
  const blocked = charts.filter((c) => !usable(c));
  return (
    <div>
      <div className="callout info" style={{ marginBottom: 12 }}>
        <Icon name="info" />
        <div>
          {tx(
            'Só entram músicas identificadas (que o YARG vai reconhecer). Versões repetidas do mesmo título aparecem agrupadas: escolha uma.',
            'Only identified songs (that YARG will recognize) can be included. Repeated versions of the same title are grouped: choose one.',
          )}
          {blocked.length > 0 &&
            tx(
              ` ${blocked.length} não identificada(s) ficam de fora — resolva na Biblioteca/Setlist se quiser incluí-las.`,
              ` ${blocked.length} unidentified song(s) are left out — resolve them in the Library/Setlist if you want to include them.`,
            )}
        </div>
      </div>
      <div className="panel">
        {charts.map((c) => {
          const dupOf = c.duplicateOf ? byRef.get(c.duplicateOf) : null;
          return (
            <label key={c.chartKey} className={`song-pick ${usable(c) ? '' : 'disabled'} ${dupOf ? 'dup' : ''}`}>
              <input type="checkbox" disabled={!usable(c)} checked={selected.has(c.chartKey)} onChange={() => toggle(c)} />
              <div>
                <div>
                  <b>{c.title}</b> {c.isCollab && <span className="small muted">({c.artist})</span>}
                </div>
                <div className="small muted">
                  {[c.album, c.year, c.charter && tx(`charter ${c.charter}`, `charter ${c.charter}`), c.playlist].filter(Boolean).join(' · ')}
                  {dupOf && tx(` · outra versão de "${dupOf.title}"`, ` · another version of "${dupOf.title}"`)}
                </div>
              </div>
              {c.drumsExpert === 'yes' && <span className="tag drums">DRUMS EXPERT</span>}
              <StatePill state={c.state} />
            </label>
          );
        })}
      </div>
      <div className="row" style={{ marginTop: 14 }}>
        <span className="small muted">{tx(`${selected.size} selecionada(s)`, `${selected.size} selected`)}</span>
        <span className="spacer" />
        <button className="btn primary" disabled={selected.size === 0} onClick={props.onNext}>
          {tx('Continuar', 'Continue')} <Icon name="next" size={14} />
        </button>
      </div>
    </div>
  );
}
