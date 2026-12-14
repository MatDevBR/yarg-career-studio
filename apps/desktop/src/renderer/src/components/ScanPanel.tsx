import { useState } from 'react';
import type { LibraryDTO } from '@ycs/services';
import { api } from '../api';
import { Icon } from './Icon';
import { fmtDate, useAction } from './ui';
import { tx } from '../i18n';

/** Botão "Escanear pastas" com estado de carregamento. */
export function ScanButton({ onDone, primary = true, label = tx('Escanear pastas de músicas', 'Scan songs folders') }: { onDone: (l: LibraryDTO) => void; primary?: boolean; label?: string }) {
  const run = useAction();
  const [busy, setBusy] = useState(false);
  return (
    <button
      className={`btn ${primary ? 'primary' : ''}`}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const l = await run(() => api.library.scan());
        setBusy(false);
        if (l) onDone(l);
      }}
    >
      <Icon name="search" /> {busy ? tx('Escaneando…', 'Scanning…') : label}
    </button>
  );
}

/** Painel completo: pastas, último resultado e concordância com o que já foi confirmado no jogo. */
export function ScanPanel({ library, setLibrary }: { library: LibraryDTO; setLibrary: (l: LibraryDTO) => void }) {
  const run = useAction();
  const scan = library.scan;
  const last = scan.last;
  const resolved = library.charts.filter((c) => c.state === 'resolved').length;
  const ambiguous = library.charts.filter((c) => c.state === 'ambiguous').length;

  return (
    <div className="panel panel-pad">
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div style={{ flex: 1, color: 'var(--text-2)', fontSize: 13 }}>
          {tx('O Career Studio lê suas pastas de músicas', 'Career Studio reads your songs folders')} <b>{tx('sem alterar nada', 'without changing anything')}</b>{' '}
          {tx('e calcula a Source de cada chart com as mesmas regras do YARG (tag', "and computes each chart's Source with the same rules as YARG (the")}{' '}
          <span className="mono">icon</span> {tx('do song.ini,', 'tag in song.ini,')} <span className="mono">game_origin</span>{' '}
          {tx('dos CONs). Assim você não precisa informar música por música.', "in CONs). So you don't have to enter it song by song.")}
        </div>
        <ScanButton onDone={setLibrary} />
      </div>

      <div style={{ marginTop: 14 }}>
        <div className="small muted" style={{ marginBottom: 6 }}>
          {scan.foldersFromYarg ? tx('Pastas encontradas na configuração do YARG:', "Folders found in YARG's settings:") : tx('Pastas escolhidas:', 'Chosen folders:')}
        </div>
        {scan.folders.length === 0 && <div className="small" style={{ color: 'var(--warn)' }}>{tx('Nenhuma pasta encontrada. Adicione a pasta onde ficam suas músicas.', 'No folder found. Add the folder where your songs are.')}</div>}
        {scan.folders.map((f) => (
          <div key={f} className="row" style={{ padding: '4px 0' }}>
            <Icon name="folder" size={16} />
            <span className="mono" style={{ flex: 1 }}>
              {f}
            </span>
            {!scan.foldersFromYarg && (
              <button className="btn sm ghost danger" onClick={async () => setLibrary((await run(() => api.library.removeScanFolder(f))) ?? library)}>
                <Icon name="x" size={14} />
              </button>
            )}
          </div>
        ))}
        <button
          className="btn sm"
          style={{ marginTop: 6 }}
          onClick={async () => {
            const l = await run(() => api.library.addScanFolderDialog());
            if (l) setLibrary(l);
          }}
        >
          <Icon name="plus" size={14} /> {tx('Adicionar pasta', 'Add folder')}
        </button>
      </div>

      {last && (
        <div className="row wrap" style={{ marginTop: 14, gap: 8 }}>
          <span className="pill ok">
            <span className="dot" /> {tx(`${resolved} de ${library.charts.length} charts com Source`, `${resolved} of ${library.charts.length} charts with Source`)}
          </span>
          {ambiguous > 0 && (
            <span className="pill warn" title={tx('A mesma música existe em mais de uma pasta com Sources diferentes; escolha ao adicionar.', 'The same song exists in more than one folder with different Sources; choose when adding.')}>
              {tx(`${ambiguous} com duas versões`, `${ambiguous} with two versions`)}
            </span>
          )}
          <span className="pill">
            {last.stats.ini} song.ini · {last.stats.con + last.stats.conExtracted} {tx('em CON', 'in CON')}{last.stats.sng ? ` · ${last.stats.sng} .sng` : ''}
          </span>
          {last.errorCount > 0 && (
            <span className="pill err" title={last.errors.map((e) => `${e.path}: ${e.message}`).join('\n')}>
              {tx(`${last.errorCount} arquivo(s) ilegível(is)`, `${last.errorCount} unreadable file(s)`)}
            </span>
          )}
          <span className="small muted">{tx(`escaneado em ${fmtDate(last.scannedAt)}`, `scanned on ${fmtDate(last.scannedAt)}`)}</span>
        </div>
      )}

      {scan.agreement && (
        <div className={`callout ${scan.agreement.disagree.length ? 'warn' : 'ok'}`} style={{ marginTop: 12 }}>
          <Icon name={scan.agreement.disagree.length ? 'alert' : 'check'} />
          <div>
            <strong>
              {tx(
                `O scan confere com ${scan.agreement.agree} de ${scan.agreement.agree + scan.agreement.disagree.length} músicas já confirmadas no jogo.`,
                `The scan matches ${scan.agreement.agree} of ${scan.agreement.agree + scan.agreement.disagree.length} songs already confirmed in game.`,
              )}
            </strong>
            {scan.agreement.disagree.length > 0 && (
              <>
                {' '}
                {tx('Divergências (vale o que foi confirmado no jogo; confira estas no editor de carreira do YARG):', 'Mismatches (what was confirmed in game wins; check these in the YARG career editor):')}
                <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                  {scan.agreement.disagree.map((d) => (
                    <li key={d.path}>
                      <b>{d.title}</b>: {tx('confirmada como', 'confirmed as')} <span className="mono">{d.confirmed}</span>, {tx('mas o arquivo atual indica', 'but the current file says')}{' '}
                      <span className="mono">{d.scanned}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
