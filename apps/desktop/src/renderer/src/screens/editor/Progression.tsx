import { useState } from 'react';
import { Icon } from '../../components/Icon';
import { CommitInput } from '../../components/ui';
import type { EditorCtx } from '../Editor';
import { tx } from '../../i18n';

export function Progression({ ctx }: { ctx: EditorCtx }) {
  const { vm, exec } = ctx;
  const [avg, setAvg] = useState('3.5');
  const p = vm.progression;
  const max = Math.max(1, p.totalNominalStars);
  const suggestion = vm.criteriaSuggestions[avg] ?? [];
  const differs = vm.tiers.some((t, i) => suggestion[i] !== undefined && suggestion[i] !== t.unlockCriteria);
  const starTiers = vm.tiers.filter((t) => t.unlockType !== 'CompletionCount');

  return (
    <div>
      <div className="stat-grid">
        <div className="stat">
          <div className="v">{p.totalSongs}</div>
          <div className="l">{tx('músicas', 'songs')}</div>
        </div>
        <div className="stat">
          <div className="v" style={{ color: 'var(--gold)' }}>
            {p.totalNominalStars}
          </div>
          <div className="l">{tx('estrelas nominais (5 por música)', 'nominal stars (5 per song)')}</div>
        </div>
        <div className="stat">
          <div className="v">{vm.tiers.length}</div>
          <div className="l">{tx('capítulos', 'chapters')}</div>
        </div>
        <div className="stat">
          <div className="v" style={{ color: p.allReachable ? 'var(--ok)' : 'var(--err)' }}>{p.allReachable ? tx('Sim', 'Yes') : tx('Não', 'No')}</div>
          <div className="l">{tx('tudo alcançável', 'all reachable')}</div>
        </div>
      </div>

      {starTiers.length > 0 && (
        <>
          <div className="section-title">{tx('Jornada (estrelas necessárias)', 'Journey (stars required)')}</div>
          <div className="panel panel-pad">
            <div className="journey">
              <div className="track" />
              {starTiers.map((t, idx) => (
                <div key={t.id} className={`mark ${t.isBonus ? "bonus" : ""} ${idx % 2 ? "alt" : ""}`} style={{ left: `${Math.min(100, ((t.unlockCriteria ?? 0) / max) * 100)}%` }}>
                  <div className="lbl" title={t.name}>
                    {t.name.split(/\s+[—-]\s+/)[0]}
                  </div>
                  <div className="pin" />
                  <div className="val">★ {t.unlockCriteria}</div>
                </div>
              ))}
            </div>
            <div className="small muted">
              {tx(
                'Requisitos são cumulativos: liberar um capítulo não exige concluir todos os anteriores. Gold stars e bônus não entram no cálculo.',
                "Requirements are cumulative: unlocking a chapter does not require finishing all previous ones. Gold stars and bonuses don't count.",
              )}
            </div>
          </div>
        </>
      )}

      <div className="section-title">{tx('Capítulos', 'Chapters')}</div>
      <div className="panel">
        <table className="table">
          <thead>
            <tr>
              <th>#</th>
              <th>{tx('Capítulo', 'Chapter')}</th>
              <th>{tx('Músicas', 'Songs')}</th>
              <th>{tx('Tipo', 'Type')}</th>
              <th style={{ width: 120 }}>{tx('Requisito', 'Requirement')}</th>
              <th>{tx('Disponível ao liberar', 'Available at unlock')}</th>
              <th>{tx('Exigência', 'Demand')}</th>
            </tr>
          </thead>
          <tbody>
            {vm.tiers.map((t, i) => {
              const ratio = t.requiredRatio ?? 0;
              const cls = t.unlockStep === null ? 'err' : ratio >= 0.9 ? 'warn' : '';
              return (
                <tr key={t.id}>
                  <td className="muted">{i + 1}</td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{t.name}</div>
                    {t.isBonus && <span className="pill gold">{tx('Bônus', 'Bonus')}</span>}
                  </td>
                  <td>{t.songs.length}</td>
                  <td>
                    <select
                      className="select sm"
                      value={t.unlockType ?? ''}
                      onChange={(e) => void exec({ type: 'setTier', tierId: t.id, fields: { UnlockType: e.target.value } })}
                    >
                      {vm.enums.UnlockType.map((u) => (
                        <option key={u} value={u}>
                          {u === 'StarCount' ? tx('Estrelas', 'Stars') : tx('Conclusões', 'Completions')}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <CommitInput
                      className="sm"
                      type="number"
                      min={0}
                      value={String(t.unlockCriteria ?? 0)}
                      onCommit={(v) => void exec({ type: 'setTier', tierId: t.id, fields: { UnlockCriteria: Math.max(0, Math.floor(Number(v) || 0)) } })}
                    />
                  </td>
                  <td className="muted">{t.unlockStep === null ? '—' : t.availableAtUnlock}</td>
                  <td>
                    {t.unlockStep === null ? (
                      <span className="pill err">{tx('inalcançável', 'unreachable')}</span>
                    ) : (
                      <div className="row">
                        <div className={`bar ${cls}`}>
                          <div style={{ width: `${Math.min(100, ratio * 100)}%` }} />
                        </div>
                        <span className="small muted">{Math.round(ratio * 100)}%</span>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {vm.tiers.length === 0 && <div className="empty">{tx('Crie capítulos na aba Setlist.', 'Create chapters in the Setlist tab.')}</div>}
      </div>

      {vm.tiers.length > 1 && (
        <>
          <div className="section-title">{tx('Sugerir requisitos', 'Suggest requirements')}</div>
          <div className="panel panel-pad">
            <div className="row wrap">
              <Icon name="wand" />
              <span>{tx('Exigir em média', 'Require on average')}</span>
              {Object.keys(vm.criteriaSuggestions).map((k) => (
                <button key={k} className={`chip ${avg === k ? 'active' : ''}`} onClick={() => setAvg(k)}>
                  {tx(k.replace('.', ','), k)} ★
                </button>
              ))}
              <span>{tx('por música dos capítulos anteriores.', 'per song of the previous chapters.')}</span>
            </div>
            <div className="row wrap" style={{ marginTop: 12, gap: 6 }}>
              {vm.tiers.map((t, i) => (
                <span key={t.id} className={`pill ${suggestion[i] !== t.unlockCriteria ? 'accent' : ''}`} title={t.name}>
                  {i + 1}: {t.unlockCriteria ?? '?'} → {suggestion[i]}
                </span>
              ))}
            </div>
            <div className="row" style={{ marginTop: 14 }}>
              <span className="small muted">{tx('Só aplica quando você confirmar. O primeiro capítulo fica sempre aberto (0).', 'Only applied when you confirm. The first chapter is always open (0).')}</span>
              <div className="spacer" />
              <button
                className="btn primary"
                disabled={!differs}
                onClick={() => void exec({ type: 'applyCriteria', values: vm.tiers.map((t, i) => ({ tierId: t.id, criteria: suggestion[i] ?? 0 })) })}
              >
                {tx('Aplicar sugestão', 'Apply suggestion')}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
