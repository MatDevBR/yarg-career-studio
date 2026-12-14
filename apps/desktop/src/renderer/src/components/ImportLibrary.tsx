import type { LibraryDTO } from '@ycs/services';
import { api } from '../api';
import { Icon } from './Icon';
import { useAction } from './ui';
import { tx } from '../i18n';

/** Botão que abre o seletor de arquivo do songs.json e atualiza a biblioteca. */
export function ImportLibraryButton({ onLoaded, primary = true, label = tx('Importar songs.json', 'Import songs.json') }: { onLoaded: (l: LibraryDTO) => void; primary?: boolean; label?: string }) {
  const run = useAction();
  return (
    <button
      className={`btn ${primary ? 'primary' : ''}`}
      onClick={async () => {
        const l = await run(() => api.library.importDialog(), tx('Biblioteca importada.', 'Library imported.'));
        if (l) onLoaded(l);
      }}
    >
      <Icon name="upload" /> {label}
    </button>
  );
}

/** Texto curto explicando de onde vem o songs.json. */
export function SongsJsonHint() {
  return (
    <div className="small muted" style={{ maxWidth: 420 }}>
      {tx('É a lista de músicas exportada pelo próprio YARG:', 'It is the song list exported by YARG itself:')} <b>Settings › File Management › Export Songs</b>{' '}
      {tx('(formato JSON). Contém só metadados — nenhuma música é copiada.', '(JSON format). It contains only metadata — no song is copied.')}
    </div>
  );
}
