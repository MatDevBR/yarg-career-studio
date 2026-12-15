import { useCallback, useEffect, useState } from 'react';
import type { LibraryDTO, ProjectSummary } from '@ycs/services';
import { api } from './api';
import { Icon } from './components/Icon';
import { ToastProvider, coverStyle, useAction, useToast } from './components/ui';
import { Shelf } from './screens/Shelf';
import { LibraryScreen } from './screens/Library';
import { Editor, type Tab } from './screens/Editor';
import { AiSettingsScreen } from './screens/AiSettings';
import { ContextsScreen } from './screens/Contexts';
import { AiWizard } from './screens/AiWizard';
import { GameCatalogScreen } from './screens/GameCatalog';
import { GameDetailScreen } from './screens/GameDetail';
import { SupportScreen } from './screens/Support';
import { tx } from './i18n';
import { UpdateBadge, UpdateWatcher, useAppInfo } from './components/Updates';
import { DownloadsIndicator } from './components/Downloads';

type Route =
  | { name: 'shelf' }
  | { name: 'library' }
  | { name: 'games' }
  | { name: 'game'; id: string }
  | { name: 'ai-new' }
  | { name: 'contexts' }
  | { name: 'settings' }
  | { name: 'support' }
  | { name: 'project'; id: string; tab: Tab };

function parseHash(): Route {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'library') return { name: 'library' };
  if (parts[0] === 'games') return parts[1] ? { name: 'game', id: decodeURIComponent(parts[1]) } : { name: 'games' };
  if (parts[0] === 'ai' && parts[1] === 'new') return { name: 'ai-new' };
  if (parts[0] === 'contexts') return { name: 'contexts' };
  if (parts[0] === 'settings') return { name: 'settings' };
  if (parts[0] === 'support') return { name: 'support' };
  if (parts[0] === 'project' && parts[1]) return { name: 'project', id: parts[1], tab: (parts[2] as Tab) ?? 'overview' };
  return { name: 'shelf' };
}

function toHash(r: Route): string {
  if (r.name === 'library') return '#/library';
  if (r.name === 'games') return '#/games';
  if (r.name === 'game') return `#/games/${encodeURIComponent(r.id)}`;
  if (r.name === 'ai-new') return '#/ai/new';
  if (r.name === 'contexts') return '#/contexts';
  if (r.name === 'settings') return '#/settings';
  if (r.name === 'support') return '#/support';
  if (r.name === 'project') return `#/project/${r.id}/${r.tab}`;
  return '#/';
}

function Shell() {
  const run = useAction();
  const toast = useToast();
  const [route, setRoute] = useState<Route>(parseHash);
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [library, setLibrary] = useState<LibraryDTO | null>(null);
  const info = useAppInfo();

  const go = useCallback((r: Route) => {
    history.replaceState(null, '', toHash(r));
    setRoute(r);
  }, []);

  const refresh = useCallback(async () => {
    const list = await run(() => api.projects.list());
    if (list) setProjects(list);
  }, [run]);

  useEffect(() => {
    void refresh();
    void run(async () => setLibrary(await api.library.get()));
  }, [refresh, run]);

  // songs.json acompanhado recarregado pelo main: atualiza tudo que depende da biblioteca.
  useEffect(
    () =>
      api.library.onChanged((r) => {
        setLibrary(r.library);
        void refresh();
        toast(
          'ok',
          tx(
            `Biblioteca atualizada automaticamente (songs.json): +${r.added} / −${r.removed} chart(s).`,
            `Library updated automatically (songs.json): +${r.added} / −${r.removed} chart(s).`,
          ),
        );
      }),
    [refresh, toast],
  );

  // Alias "first" (usado no modo de verificação): abre o projeto mais recente.
  useEffect(() => {
    if (route.name === 'project' && route.id === 'first' && projects?.[0]) go({ ...route, id: projects[0].id });
  }, [route, projects, go]);

  useEffect(() => {
    const onHash = () => setRoute(parseHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const openProject = (id: string, tab: Tab = 'overview') => go({ name: 'project', id, tab });

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <Icon name="disc" size={20} />
          </div>
          <div className="brand-name">
            Career Studio
            <small>
              {tx('para YARG', 'for YARG')}
              {info?.mode === 'dev' && <span className="dev-badge" title={tx('Código-fonte: dados separados do app instalado', 'Source code: data separate from the installed app')}>DEV</span>}
            </small>
          </div>
        </div>
        <nav className="nav">
          <button className={`nav-item ${route.name === 'shelf' ? 'active' : ''}`} onClick={() => (go({ name: 'shelf' }), void refresh())}>
            <Icon name="shelf" /> {tx('Estante', 'Shelf')}
          </button>
          <button className={`nav-item ${route.name === 'library' ? 'active' : ''}`} onClick={() => go({ name: 'library' })}>
            <Icon name="library" /> {tx('Biblioteca', 'Library')}
          </button>
          <button className={`nav-item ${route.name === 'games' || route.name === 'game' ? 'active' : ''}`} onClick={() => go({ name: 'games' })}>
            <Icon name="trophy" /> {tx('Carreiras de jogos', 'Game Careers')}
          </button>
          <div className="nav-label">{tx('IA (opcional)', 'AI (optional)')}</div>
          <button className={`nav-item ${route.name === 'ai-new' ? 'active' : ''}`} onClick={() => go({ name: 'ai-new' })}>
            <Icon name="wand" /> {tx('Criar com IA', 'Create with AI')}
          </button>
          <button className={`nav-item ${route.name === 'contexts' ? 'active' : ''}`} onClick={() => go({ name: 'contexts' })}>
            <Icon name="book" /> {tx('Contextos de banda', 'Band contexts')}
          </button>
          <button className={`nav-item ${route.name === 'settings' ? 'active' : ''}`} onClick={() => go({ name: 'settings' })}>
            <Icon name="gear" /> {tx('Configurações', 'Settings')}
          </button>
          <button className={`nav-item support-nav ${route.name === 'support' ? 'active' : ''}`} onClick={() => go({ name: 'support' })}>
            <Icon name="heart" /> {tx('Apoiar o desenvolvimento', 'Support Development')}
          </button>
        </nav>
        {projects && projects.length > 0 && (
          <nav className="nav" style={{ minHeight: 0, overflow: 'auto' }}>
            <div className="nav-label">{tx('Recentes', 'Recent')}</div>
            {projects.slice(0, 8).map((p) => (
              <button
                key={p.id}
                className={`nav-item ${route.name === 'project' && route.id === p.id ? 'active' : ''}`}
                onClick={() => openProject(p.id)}
                title={p.name}
              >
                <span className="thumb" style={coverStyle(p.backgroundUrl, p.name)} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.name}</span>
              </button>
            ))}
          </nav>
        )}
        <DownloadsIndicator />
        <UpdateWatcher />
        <div className="sidebar-foot">
          <UpdateBadge />
          {tx('Modo manual funciona offline', 'Manual mode works offline')}
          <br />
          {tx('Formato', 'Format')}: YARG Nightly b4472
        </div>
      </aside>

      {route.name === 'shelf' &&
        (projects ? (
          <main className="main">
            <Shelf projects={projects} onOpen={openProject} refresh={refresh} library={library} setLibrary={setLibrary} />
          </main>
        ) : (
          <div className="loading">{tx('Carregando…', 'Loading…')}</div>
        ))}
      {route.name === 'library' && (
        <main className="main">
          <LibraryScreen library={library} setLibrary={setLibrary} />
        </main>
      )}
      {route.name === 'games' && (
        <main className="main">
          <GameCatalogScreen library={library} onOpen={(id) => go({ name: 'game', id })} />
        </main>
      )}
      {route.name === 'game' && (
        <main className="main">
          <GameDetailScreen
            key={route.id}
            id={route.id}
            library={library}
            onBack={() => go({ name: 'games' })}
            onCreated={(id, customize) => {
              void refresh();
              if (customize) openProject(id);
              else go({ name: 'shelf' });
            }}
          />
        </main>
      )}
      {route.name === 'ai-new' && (
        <main className="main">
          <AiWizard onOpenProject={(id) => openProject(id)} refresh={refresh} />
        </main>
      )}
      {route.name === 'contexts' && (
        <main className="main">
          <ContextsScreen />
        </main>
      )}
      {route.name === 'settings' && (
        <main className="main">
          <AiSettingsScreen />
        </main>
      )}
      {route.name === 'support' && (
        <main className="main">
          <SupportScreen />
        </main>
      )}
      {route.name === 'project' && route.id !== 'first' && (
        <Editor
          key={route.id}
          projectId={route.id}
          tab={route.tab}
          library={library}
          setLibrary={setLibrary}
          onTab={(tab) => go({ ...route, tab })}
          onBack={() => (go({ name: 'shelf' }), void refresh())}
          onChanged={() => void refresh()}
        />
      )}
    </div>
  );
}

export function App() {
  return (
    <ToastProvider>
      <Shell />
    </ToastProvider>
  );
}
