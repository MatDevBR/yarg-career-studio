import { useState } from 'react';
import type { LibraryDTO, ProjectSummary } from '@ycs/services';
import { ImportLibraryButton, SongsJsonHint } from '../components/ImportLibrary';
import { api } from '../api';
import { Icon } from '../components/Icon';
import { ExportDialog } from '../components/ExportDialog';
import { Field, Modal, coverStyle, fmtDate, useAction } from '../components/ui';
import { tx } from '../i18n';

export function StatusPills({ p }: { p: ProjectSummary }) {
  const s = p.status;
  if (s.errors === 0 && s.pending === 0) {
    return (
      <span className="pill ok">
        <span className="dot" /> {tx('Pronta', 'Ready')}
      </span>
    );
  }
  return (
    <>
      {s.errors > 0 && <span className="pill err">{s.errors} {tx(s.errors > 1 ? 'erros' : 'erro', s.errors > 1 ? 'errors' : 'error')}</span>}
      {s.pending > 0 && <span className="pill warn">{s.pending} {tx(s.pending > 1 ? 'pendentes' : 'pendente', 'pending')}</span>}
    </>
  );
}

export function Shelf(props: {
  projects: ProjectSummary[];
  onOpen: (id: string, tab?: 'overview' | 'setlist' | 'progression' | 'review') => void;
  refresh: () => Promise<void>;
  library: LibraryDTO | null;
  setLibrary: (l: LibraryDTO) => void;
}) {
  const run = useAction();
  const [creating, setCreating] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const featured = props.projects[0];

  const importPreset = async () => {
    const vm = await run(() => api.projects.importDialog());
    if (vm) {
      await props.refresh();
      props.onOpen(vm.summary.id);
    }
  };

  const duplicate = async (p: ProjectSummary) => {
    const copy = await run(() => api.projects.duplicate(p.id), tx('Cópia criada com IDs novos.', 'Copy created with new IDs.'));
    if (copy) await props.refresh();
  };

  const remove = async (p: ProjectSummary) => {
    await run(() => api.projects.remove(p.id));
    await props.refresh();
  };

  return (
    <div className="page">
      {featured ? (
        <section className="hero">
          <div className="hero-art" style={coverStyle(featured.backgroundUrl, featured.name)} />
          <div className="hero-body">
            <div className="hero-kicker">{tx('Continuar de onde parou', 'Pick up where you left off')}</div>
            <h2>{featured.title || featured.name}</h2>
            <p>{featured.description || tx('Sem descrição ainda.', 'No description yet.')}</p>
            <div className="hero-meta">
              <span>
                <b>{featured.tierCount}</b> {tx('capítulos', 'chapters')}
              </span>
              <span>
                <b>{featured.songCount}</b> {tx('músicas', 'songs')}
              </span>
              <span>
                <Icon name="star" size={13} /> <b>{featured.nominalStars}</b> {tx('estrelas', 'stars')}
              </span>
              <span className="row" style={{ gap: 6 }}>
                <StatusPills p={featured} />
              </span>
            </div>
            <div className="row">
              <button className="btn primary lg" disabled title={tx('Iniciar o YARG pela estante chega na próxima etapa (Fase 2).', 'Launching YARG from the shelf comes in a later stage (Phase 2).')}>
                <Icon name="play" /> {tx('Jogar', 'Play')}
              </button>
              <button className="btn lg" onClick={() => props.onOpen(featured.id)}>
                <Icon name="edit" /> {tx('Editar', 'Edit')}
              </button>
              <button className="btn lg" onClick={() => setExporting(featured.id)}>
                <Icon name="download" /> {tx('Exportar', 'Export')}
              </button>
            </div>
            <div className="small muted" style={{ marginTop: 10 }}>
              {tx('“Jogar” chega na próxima etapa. Por enquanto, exporte e importe no YARG.', '“Play” comes in a later stage. For now, export and import it in YARG.')}
            </div>
          </div>
        </section>
      ) : (
        <section className="hero">
          <div className="hero-art" style={{ backgroundImage: 'radial-gradient(circle at 80% 20%, rgba(255,61,90,.35), transparent 50%), radial-gradient(circle at 60% 90%, rgba(255,194,61,.2), transparent 45%)' }} />
          <div className="hero-body">
            <div className="hero-kicker">{tx('Bem-vindo', 'Welcome')}</div>
            <h2>{tx('Transforme sua biblioteca em jogos com começo, meio e fim.', 'Turn your library into games with a beginning, a middle and an end.')}</h2>
            <p>{tx('Crie campanhas de carreira para o YARG a partir das músicas que você já tem — por artista, era, gênero ou desafio.', 'Create career campaigns for YARG from the songs you already have — by artist, era, genre or challenge.')}</p>
            <div className="row">
              <button className="btn primary lg" onClick={() => setCreating(true)}>
                <Icon name="plus" /> {tx('Criar jogo', 'Create game')}
              </button>
              <a className="btn lg" href="#/ai/new">
                <Icon name="wand" /> {tx('Criar com IA', 'Create with AI')}
              </a>
              <button className="btn lg" onClick={() => void importPreset()}>
                <Icon name="upload" /> {tx('Importar .preset', 'Import .preset')}
              </button>
            </div>
          </div>
        </section>
      )}

      {props.library && !props.library.loaded && (
        <div className="callout info" style={{ marginBottom: 26, alignItems: 'center' }}>
          <Icon name="library" />
          <div style={{ flex: 1 }}>
            <strong>{tx('Primeiro passo: carregue sua biblioteca de músicas.', 'First step: load your song library.')}</strong>
            <SongsJsonHint />
          </div>
          <ImportLibraryButton onLoaded={props.setLibrary} />
        </div>
      )}

      <div className="page-head" style={{ marginBottom: 16 }}>
        <div>
          <h1 style={{ fontSize: 22 }}>{tx('Seus jogos', 'Your games')}</h1>
          <p>{tx(`${props.projects.length} campanha${props.projects.length === 1 ? '' : 's'} na estante`, `${props.projects.length} campaign${props.projects.length === 1 ? '' : 's'} on the shelf`)}</p>
        </div>
        <div className="row">
          <button className="btn" onClick={() => void importPreset()}>
            <Icon name="upload" /> {tx('Importar .preset', 'Import .preset')}
          </button>
          <a className="btn" href="#/ai/new">
            <Icon name="wand" /> {tx('Criar com IA', 'Create with AI')}
          </a>
          <button className="btn primary" onClick={() => setCreating(true)}>
            <Icon name="plus" /> {tx('Criar jogo', 'Create game')}
          </button>
        </div>
      </div>

      <div className="shelf">
        {props.projects.map((p) => (
          <div key={p.id} className="game-card" tabIndex={0} onClick={() => props.onOpen(p.id)} onKeyDown={(e) => e.key === 'Enter' && props.onOpen(p.id)}>
            <div className="cover" style={coverStyle(p.backgroundUrl, p.name)}>
              <div className="cover-badges">
                <span className="row" style={{ gap: 4 }}>
                  <StatusPills p={p} />
                </span>
                {p.sharedPresetIdWith.length > 0 && (
                  <span className="pill info" title={tx('Outro projeto da estante tem o mesmo Id de preset (versões da mesma campanha).', 'Another project on the shelf has the same preset Id (versions of the same campaign).')}>
                    {tx('mesmo Id', 'same Id')}
                  </span>
                )}
              </div>
              {p.origin.kind === 'game' && (
                <span className="pill accent origin-badge" title={tx(`Recriação não oficial de ${p.origin.gameTitle}`, `Unofficial recreation of ${p.origin.gameTitle}`)}>
                  {tx('Recriação', 'Recreation')}
                </span>
              )}
              <div className="cover-title">{p.title || p.name}</div>
              <div className="cover-actions" onClick={(e) => e.stopPropagation()}>
                <div style={{ display: 'grid', gap: 8 }}>
                  <button className="btn primary" onClick={() => props.onOpen(p.id)}>
                    <Icon name="edit" /> {tx('Editar', 'Edit')}
                  </button>
                  <button className="btn" onClick={() => setExporting(p.id)}>
                    <Icon name="download" /> {tx('Exportar', 'Export')}
                  </button>
                  <div className="row" style={{ justifyContent: 'center', gap: 6 }}>
                    <button className="btn icon-btn" title={tx('Duplicar com IDs novos', 'Duplicate with new IDs')} onClick={() => void duplicate(p)}>
                      <Icon name="copy" size={16} />
                    </button>
                    <button className="btn icon-btn danger" title={tx('Remover da estante', 'Remove from shelf')} onClick={() => void remove(p)}>
                      <Icon name="trash" size={16} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
            <div className="game-meta">
              <div className="name">{p.name}</div>
              <div className="sub">
                {tx(`${p.tierCount} capítulos · ${p.songCount} músicas · editado ${fmtDate(p.updatedAt)}`, `${p.tierCount} chapters · ${p.songCount} songs · edited ${fmtDate(p.updatedAt)}`)}
              </div>
            </div>
          </div>
        ))}
        <div className="game-card new-card" tabIndex={0} onClick={() => setCreating(true)} onKeyDown={(e) => e.key === 'Enter' && setCreating(true)}>
          <div className="cover">
            <div>
              <Icon name="plus" size={30} />
              {tx('Criar jogo', 'Create game')}
            </div>
          </div>
        </div>
      </div>

      {creating && (
        <NewProjectDialog
          onClose={() => setCreating(false)}
          onCreated={async (id) => {
            setCreating(false);
            await props.refresh();
            props.onOpen(id, 'setlist');
          }}
        />
      )}
      {exporting && <ExportDialog projectId={exporting} onClose={() => setExporting(null)} onDone={() => void props.refresh()} />}
    </div>
  );
}

function NewProjectDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const run = useAction();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const create = async () => {
    const vm = await run(() => api.projects.create({ name, title: name, description }));
    if (vm) onCreated(vm.summary.id);
  };
  return (
    <Modal
      title={tx('Criar jogo', 'Create game')}
      icon="plus"
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            {tx('Cancelar', 'Cancel')}
          </button>
          <button className="btn primary" disabled={!name.trim()} onClick={() => void create()}>
            {tx('Criar e montar setlist', 'Create and build the setlist')}
          </button>
        </>
      }
    >
      <Field label={tx('Nome da campanha', 'Campaign name')} hint={tx('Aparece no menu de carreira do YARG. Ex.: Rock Band: Linkin Park', 'Shown in the YARG career menu. E.g.: Rock Band: Linkin Park')}>
        <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && name.trim() && void create()} />
      </Field>
      <Field label={tx('Descrição (opcional)', 'Description (optional)')}>
        <textarea className="textarea" value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <div className="callout info">
        <Icon name="info" />
        <div>
          {tx('Uma campanha nova recebe um Id novo. Para editar uma campanha que você já joga, use', 'A new campaign gets a new Id. To edit a campaign you already play, use')} <b>{tx('Importar .preset', 'Import .preset')}</b>{' '}
          {tx('— os IDs são preservados.', '— the IDs are preserved.')}
        </div>
      </div>
    </Modal>
  );
}
