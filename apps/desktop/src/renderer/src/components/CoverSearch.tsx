/**
 * Capas do SteamGridDB: cartão da chave (Configurações e diálogo) e o diálogo de busca.
 * A chave do usuário fica no processo main; aqui só chegam status, jogos e miniaturas (data: URLs).
 * Nada é aplicado sem o clique em "Usar esta capa".
 */
import { useEffect, useRef, useState } from 'react';
import type { CoverGameDTO, CoverOptionDTO, CoverSourceStatusDTO, GameDetailDTO } from '@ycs/services';
import { api } from '../api';
import { Icon } from './Icon';
import { Modal, useAction } from './ui';
import { fmtNumber, tx } from '../i18n';

/** Liga/desliga a busca automática (Configurações). */
export function SteamGridDbAutoToggle(props: { status: CoverSourceStatusDTO; onChange: (s: CoverSourceStatusDTO) => void }) {
  const run = useAction();
  return (
    <>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={props.status.autoEnabled}
          onChange={async (e) => {
            const st = await run(() => api.covers.setAuto(e.target.checked));
            if (st) props.onChange(st);
          }}
        />
        {tx('Buscar sozinho a capa dos jogos sem capa ao abrir Carreiras de jogos', 'Automatically fetch covers for games without one when opening Game Careers')}
      </label>
      <div className="small muted" style={{ marginLeft: 23, marginTop: 4, lineHeight: 1.5 }}>
        {tx(
          'Usa o resultado com o mesmo nome do jogo (ou o primeiro, marcado para você conferir) e a capa mais bem avaliada. Nunca troca uma capa que você escolheu ou importou, e uma capa removida não volta sozinha.',
          'Uses the result with the same name as the game (or the first one, flagged for you to check) and the best-rated cover. It never replaces a cover you chose or imported, and a removed cover does not come back on its own.',
        )}
      </div>
    </>
  );
}

export function SteamGridDbKeyCard(props: { status: CoverSourceStatusDTO; onChange: (s: CoverSourceStatusDTO) => void; compact?: boolean }) {
  const run = useAction();
  const [editing, setEditing] = useState(!props.status.configured && !!props.compact);
  const [value, setValue] = useState('');
  const [result, setResult] = useState<string | null>(null);
  const s = props.status;
  return (
    <div className="issue" style={{ gridTemplateColumns: props.compact ? '1fr auto' : '190px 1fr auto', alignItems: 'center' }}>
      {!props.compact && (
        <div>
          <div style={{ fontWeight: 600 }}>SteamGridDB</div>
          <div className="small muted">{tx('Capas dos jogos do catálogo', 'Covers for the catalog games')}</div>
        </div>
      )}
      <div>
        {editing ? (
          <input
            className="input mono"
            type="password"
            autoFocus
            autoComplete="off"
            spellCheck={false}
            placeholder={tx('Cole a chave da API aqui', 'Paste the API key here')}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        ) : s.configured ? (
          <span className="pill ok">
            <span className="dot" /> {tx('configurada', 'configured')} <span className="mono">{s.hint}</span>
          </span>
        ) : (
          <span className="muted small">{tx('sem chave', 'no key')}</span>
        )}
        {!s.secureStorage && <div className="small" style={{ marginTop: 4, color: 'var(--err)' }}>{tx('Armazenamento seguro indisponível: a chave não pode ser salva.', 'Secure storage unavailable: the key cannot be saved.')}</div>}
        {result && <div className="small" style={{ marginTop: 4, color: result.startsWith('✓') ? 'var(--ok)' : 'var(--err)' }}>{result}</div>}
      </div>
      <div className="row" style={{ gap: 6 }}>
        {editing ? (
          <>
            <button
              className="btn primary sm"
              disabled={!value.trim()}
              onClick={async () => {
                const st = await run(() => api.covers.setKey(value), tx('Chave salva com segurança.', 'Key saved securely.'));
                if (st) {
                  props.onChange(st);
                  setEditing(false);
                  setValue('');
                  setResult(null);
                }
              }}
            >
              {tx('Salvar', 'Save')}
            </button>
            {(s.configured || !props.compact) && (
              <button className="btn ghost sm" onClick={() => (setEditing(false), setValue(''))}>
                {tx('Cancelar', 'Cancel')}
              </button>
            )}
          </>
        ) : (
          <>
            <button className="btn sm" disabled={!s.secureStorage} onClick={() => setEditing(true)}>
              {s.configured ? tx('Trocar', 'Change') : tx('Adicionar', 'Add')}
            </button>
            {s.configured && (
              <>
                <button
                  className="btn sm"
                  onClick={async () => {
                    setResult(tx('Testando…', 'Testing…'));
                    const r = await run(() => api.covers.test());
                    setResult(r ? (r.ok ? tx('✓ Chave aceita pelo SteamGridDB.', '✓ Key accepted by SteamGridDB.') : r.error) : null);
                  }}
                >
                  {tx('Testar', 'Test')}
                </button>
                <button
                  className="btn ghost sm danger"
                  onClick={async () => {
                    const st = await run(() => api.covers.removeKey(), tx('Chave removida.', 'Key removed.'));
                    if (st) (props.onChange(st), setResult(null));
                  }}
                >
                  {tx('Remover', 'Remove')}
                </button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** Texto curto que explica a chave e o que vai para a rede. */
export function SteamGridDbHelp(props: { keyPage: string }) {
  return (
    <div className="small muted" style={{ lineHeight: 1.55 }}>
      {tx(
        'O SteamGridDB é um banco de capas feito pela comunidade. Para buscar nele, crie uma conta gratuita e gere a sua chave da API na página de preferências. Só o nome do jogo pesquisado vai para o SteamGridDB; a capa escolhida é baixada para este computador e funciona offline depois.',
        'SteamGridDB is a community-made cover database. To search it, create a free account and generate your API key on the preferences page. Only the searched game name goes to SteamGridDB; the chosen cover is downloaded to this computer and works offline afterwards.',
      )}{' '}
      <button className="link-btn" onClick={() => void api.shell.openExternal(props.keyPage).catch(() => {})}>
        {tx('Gerar minha chave', 'Get my key')}
      </button>
    </div>
  );
}

export function CoverCredit(props: { game: Pick<GameDetailDTO, 'coverCredit' | 'coverUrl'>; className?: string }) {
  const c = props.game.coverCredit;
  if (!props.game.coverUrl || !c) return null;
  return (
    <>
      <div className={props.className ?? 'hint'}>
        {coverCreditText(c.author)}
        {c.auto && tx(' · escolhida automaticamente', ' · chosen automatically')}
      </div>
      {c.auto && c.exactMatch === false && (
        <div className="hint gd-credit" style={{ color: 'var(--warn)' }}>
          {tx(
            `Nenhum resultado tinha exatamente este nome; foi usado o primeiro ("${c.sgdbGameName}"). Confira se é o jogo certo.`,
            `No result had exactly this name; the first one was used ("${c.sgdbGameName}"). Check that it is the right game.`,
          )}
        </div>
      )}
    </>
  );
}

export const coverCreditText = (author: string | null) =>
  author ? tx(`Capa: ${author} via SteamGridDB`, `Cover: ${author} via SteamGridDB`) : tx('Capa via SteamGridDB', 'Cover via SteamGridDB');

type Step = { kind: 'games' } | { kind: 'grids'; game: CoverGameDTO };

export function CoverSearchDialog(props: { game: GameDetailDTO; onClose: () => void; onApplied: (g: GameDetailDTO) => void }) {
  const run = useAction();
  const [status, setStatus] = useState<CoverSourceStatusDTO | null>(null);
  const credit = props.game.coverCredit;
  const [step, setStep] = useState<Step>(credit ? { kind: 'grids', game: { id: credit.sgdbGameId, name: credit.sgdbGameName, year: null, verified: false } } : { kind: 'games' });
  const [term, setTerm] = useState(props.game.title);
  const [games, setGames] = useState<CoverGameDTO[] | null>(null);
  const [grids, setGrids] = useState<CoverOptionDTO[] | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const searchedOnce = useRef(false);

  useEffect(() => {
    void run(async () => setStatus(await api.covers.status()));
  }, [run]);

  const search = async (t: string) => {
    setBusy(true);
    setError(null);
    try {
      setGames(await api.covers.search(t));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setGames(null);
    } finally {
      setBusy(false);
    }
  };

  // Primeira busca automática com o título do jogo (só o termo vai para o SteamGridDB).
  useEffect(() => {
    if (status?.configured && step.kind === 'games' && !searchedOnce.current) {
      searchedOnce.current = true;
      void search(term);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status?.configured, step.kind]);

  useEffect(() => {
    if (!status?.configured || step.kind !== 'grids') return;
    let alive = true;
    setGrids(null);
    setSelected(null);
    setBusy(true);
    setError(null);
    api.covers
      .grids(step.game.id)
      .then((g) => alive && setGrids(g))
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => alive && setBusy(false));
    return () => {
      alive = false;
    };
  }, [status?.configured, step]);

  const chosen = grids?.find((g) => g.gridId === selected) ?? null;
  const apply = async () => {
    if (step.kind !== 'grids' || !chosen) return;
    setBusy(true);
    const g = await run(() => api.covers.apply({ templateId: props.game.id, gameId: step.game.id, gameName: step.game.name, gridId: chosen.gridId }), tx('Capa aplicada.', 'Cover applied.'));
    setBusy(false);
    if (g) props.onApplied(g);
  };

  const footer =
    status?.configured && step.kind === 'grids' ? (
      <>
        {chosen && (
          <button className="btn ghost" onClick={() => void api.shell.openExternal(chosen.url).catch(() => {})}>
            <Icon name="link" size={15} /> {tx('Ver imagem original', 'View original image')}
          </button>
        )}
        <div className="spacer" />
        <button className="btn ghost" onClick={props.onClose}>
          {tx('Cancelar', 'Cancel')}
        </button>
        <button className="btn primary" disabled={!chosen || busy} onClick={() => void apply()}>
          <Icon name="check" size={15} /> {tx('Usar esta capa', 'Use this cover')}
        </button>
      </>
    ) : undefined;

  return (
    <Modal title={tx(`Capa de ${props.game.shortTitle || props.game.title}`, `Cover for ${props.game.shortTitle || props.game.title}`)} onClose={props.onClose} wide icon="image" footer={footer}>
      {!status && <div className="hint">{tx('Carregando…', 'Loading…')}</div>}

      {status && !status.configured && (
        <div className="sgdb-setup">
          <div className="callout info" style={{ marginBottom: 14 }}>
            <Icon name="info" />
            <SteamGridDbHelp keyPage={status.keyPage} />
          </div>
          <div className="panel">
            <SteamGridDbKeyCard status={status} onChange={setStatus} compact />
          </div>
          <div className="hint" style={{ marginTop: 10 }}>
            {tx('A chave também pode ser trocada ou removida em Configurações › Capas de jogos.', 'The key can also be changed or removed in Settings › Game covers.')}
          </div>
        </div>
      )}

      {status?.configured && step.kind === 'games' && (
        <>
          <form
            className="row"
            style={{ gap: 8, marginBottom: 12 }}
            onSubmit={(e) => {
              e.preventDefault();
              void search(term);
            }}
          >
            <div className="search" style={{ flex: 1 }}>
              <Icon name="search" size={16} />
              <input className="input" autoFocus value={term} onChange={(e) => setTerm(e.target.value)} placeholder={tx('Nome do jogo…', 'Game name…')} maxLength={100} />
            </div>
            <button className="btn" type="submit" disabled={busy || !term.trim()}>
              {tx('Buscar', 'Search')}
            </button>
          </form>
          <div className="hint" style={{ marginBottom: 10 }}>
            {tx('Escolha o jogo certo: a busca pode trazer versões parecidas (outras plataformas, edições, mobile).', 'Pick the right game: the search may return similar versions (other platforms, editions, mobile).')}
          </div>
          {error && <div className="callout err" style={{ marginBottom: 10 }}><Icon name="alert" /> <div>{error}</div></div>}
          {busy && <div className="hint">{tx('Buscando…', 'Searching…')}</div>}
          {!busy && games && games.length === 0 && <div className="hint">{tx('Nenhum jogo encontrado. Tente outro nome.', 'No game found. Try another name.')}</div>}
          {!busy && games && games.length > 0 && (
            <div className="sgdb-games">
              {games.map((g) => (
                <button key={g.id} className="sgdb-game" onClick={() => setStep({ kind: 'grids', game: g })}>
                  <span className="sgdb-game-name">{g.name}</span>
                  {g.year && <span className="pill">{g.year}</span>}
                  {g.verified && <span className="pill ok" title={tx('Jogo verificado pelo SteamGridDB', 'Game verified by SteamGridDB')}>{tx('verificado', 'verified')}</span>}
                  <Icon name="next" size={15} />
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {status?.configured && step.kind === 'grids' && (
        <>
          <div className="row" style={{ marginBottom: 12, gap: 10 }}>
            <div style={{ fontWeight: 600 }}>{step.game.name || tx('Jogo escolhido', 'Chosen game')}</div>
            <div className="spacer" />
            <button
              className="btn ghost sm"
              onClick={() => {
                setStep({ kind: 'games' });
                if (!games) {
                  searchedOnce.current = true;
                  void search(term);
                }
              }}
            >
              <Icon name="back" size={14} /> {tx('Trocar jogo', 'Change game')}
            </button>
          </div>
          {error && <div className="callout err" style={{ marginBottom: 10 }}><Icon name="alert" /> <div>{error}</div></div>}
          {busy && !grids && <div className="hint">{tx('Carregando capas…', 'Loading covers…')}</div>}
          {grids && grids.length === 0 && <div className="hint">{tx('Esse jogo não tem capas em retrato no SteamGridDB. Tente outro resultado da busca.', 'This game has no portrait covers on SteamGridDB. Try another search result.')}</div>}
          {grids && grids.length > 0 && (
            <>
              <div className="sgdb-grid">
                {grids.map((g) => (
                  <button key={g.gridId} className={`sgdb-cover ${selected === g.gridId ? 'selected' : ''}`} onClick={() => setSelected(g.gridId)} title={coverCreditText(g.author)}>
                    {g.thumbData ? <img src={g.thumbData} alt="" /> : <div className="sgdb-nothumb">{tx('sem miniatura', 'no preview')}</div>}
                    <div className="sgdb-meta">
                      <span>{g.author ?? '—'}</span>
                      <span title={tx('Votos no SteamGridDB', 'Votes on SteamGridDB')}>▲ {fmtNumber(g.upvotes - g.downvotes)}</span>
                    </div>
                  </button>
                ))}
              </div>
              <div className="hint" style={{ marginTop: 10 }}>
                {tx(
                  'Capas feitas pela comunidade do SteamGridDB. A escolhida é baixada para este computador, com o crédito do autor. Campanhas criadas depois usam essa capa como imagem de fundo.',
                  'Covers made by the SteamGridDB community. The chosen one is downloaded to this computer, with the author credit. Campaigns created afterwards use this cover as their background image.',
                )}
              </div>
            </>
          )}
        </>
      )}
    </Modal>
  );
}
