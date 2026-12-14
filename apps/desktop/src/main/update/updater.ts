/**
 * Atualizações pelo GitHub Releases (electron-updater) com verificação própria de autenticidade.
 *
 * Fluxo: verificar → (usuário) baixar → conferir hash + assinatura Ed25519 → (usuário) instalar
 * agora ou ao fechar. Nada é baixado nem instalado sem ação do usuário; sem rede, a verificação
 * falha em silêncio (automática) ou com aviso (manual) e o app continua funcionando offline.
 *
 * - O electron-updater confere o sha512 do latest.yml (integridade). A autenticidade vem do campo
 *   `ycsSignature` que o workflow de release acrescenta ao latest.yml (ver scripts/release/sign.mjs).
 *   O gancho verifyUpdateCodeSignature do electron-updater só roda com Authenticode configurado,
 *   por isso a verificação é feita aqui, depois do download e antes de liberar a instalação.
 * - autoDownload e autoInstallOnAppQuit ficam desligados até o usuário escolher.
 * - Portátil: só avisa e oferece a página de download (o electron-updater só atualiza o NSIS).
 */
import { app } from 'electron';
import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { NsisUpdater, type UpdateInfo } from 'electron-updater';
import { checkDownloadedUpdate, pendingInstallOutcome, releaseNotesText, shouldOfferUpdate, type Studio, type UpdatePrefs } from '@ycs/services';
import { tx } from '@ycs/core';
import { RELEASES_PAGE, type UpdateErrorKind, type UpdateState } from '../../shared/update';
import { UPDATE_PUBLIC_KEY } from './publicKey';

const CHECK_TIMEOUT_MS = 30_000;
const STARTUP_DELAY_MS = 5_000;

interface UpdaterDeps {
  studio: Studio;
  /** Publica o estado para a janela (canal só de saída). */
  emit: (s: UpdateState) => void;
  logDir: string;
  portable: boolean;
  disabledReason: UpdateState['disabledReason'];
}

/** Log simples em arquivo (para diagnóstico e recuperação): <userData>/logs/updater.log, ~1 MB. */
function fileLogger(dir: string) {
  const file = join(dir, 'updater.log');
  const write = (level: string, args: unknown[]) => {
    try {
      mkdirSync(dir, { recursive: true });
      if (existsSync(file) && statSync(file).size > 1_000_000) renameSync(file, file + '.1');
      const line = args.map((a) => (a instanceof Error ? a.message : typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
      appendFileSync(file, `${new Date().toISOString()} ${level} ${line}\n`);
    } catch {
      /* log nunca derruba o app */
    }
  };
  return {
    info: (...a: unknown[]) => write('INFO', a),
    warn: (...a: unknown[]) => write('WARN', a),
    error: (...a: unknown[]) => write('ERROR', a),
    debug: () => {},
  };
}

/** Classifica falhas de rede/feed para mensagens úteis. */
export function classifyUpdateError(e: unknown): UpdateErrorKind {
  const msg = e instanceof Error ? `${(e as { code?: string }).code ?? ''} ${e.message}` : String(e);
  if (/ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_NETWORK|ERR_CONNECTION|ERR_TIMED_OUT|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|net::|timeout/i.test(msg)) return 'offline';
  if (/\b404\b|No published versions|Unable to find latest version|ERR_UPDATER_LATEST_VERSION_NOT_FOUND|ERR_UPDATER_CHANNEL_FILE_NOT_FOUND/i.test(msg)) return 'no-releases';
  return 'other';
}

function errorText(kind: UpdateErrorKind, e?: unknown): string {
  const detail = e instanceof Error ? e.message.split('\n')[0]!.slice(0, 300) : '';
  switch (kind) {
    case 'offline':
      return tx('Sem conexão com o GitHub. O app continua funcionando normalmente; tente de novo mais tarde.', 'No connection to GitHub. The app keeps working normally; try again later.');
    case 'no-releases':
      return tx('Nenhuma versão publicada foi encontrada no repositório de releases.', 'No published version was found in the releases repository.');
    case 'download':
      return tx(`O download da atualização falhou. Tente de novo. (${detail})`, `The update download failed. Try again. (${detail})`);
    case 'signature':
      return tx(
        'A atualização baixada NÃO passou na verificação de autenticidade e foi descartada. Nada foi instalado. Baixe o instalador manualmente da página oficial de releases.',
        'The downloaded update did NOT pass the authenticity check and was discarded. Nothing was installed. Download the installer manually from the official releases page.',
      );
    case 'install':
      return tx(`Não foi possível iniciar o instalador. (${detail})`, `Could not start the installer. (${detail})`);
    default:
      return tx(`Falha ao verificar atualizações. (${detail})`, `Failed to check for updates. (${detail})`);
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e)),
    );
  });
}

type FeedInfo = UpdateInfo & { ycsSignature?: string };

export class UpdateController {
  private state: UpdateState;
  private updater: NsisUpdater | null = null;
  private info: FeedInfo | null = null;
  private dismissed = false;
  private readonly publicKey: string;
  private readonly log;

  constructor(private readonly deps: UpdaterDeps) {
    const testFeed = process.env['YCS_UPDATE_FEED_URL'];
    const testKey = process.env['YCS_UPDATE_PUBKEY'];
    const useTest = !!(testFeed && testKey);
    this.publicKey = useTest ? testKey! : UPDATE_PUBLIC_KEY;
    this.log = fileLogger(deps.logDir);
    const prefs = deps.studio.appSettings().updates;
    const disabledReason = deps.disabledReason ?? (this.publicKey ? null : 'no-key');
    this.state = {
      status: disabledReason ? 'disabled' : 'idle',
      currentVersion: app.getVersion(),
      disabledReason,
      portable: deps.portable,
      checkOnStartup: prefs.checkOnStartup,
      available: null,
      progress: null,
      error: null,
      lastCheckAt: null,
      prompt: false,
      installOnQuit: false,
      previousInstallFailed: null,
      testFeed: useTest,
    };
    if (disabledReason) return;

    const u = new NsisUpdater();
    u.logger = this.log;
    u.autoDownload = false;
    u.autoInstallOnAppQuit = false;
    u.allowDowngrade = false;
    // Só o instalador completo (sem web installer); evita também o aviso do electron-updater.
    u.disableWebInstaller = true;
    // Versões alpha/beta recebem pré-releases (o electron-updater já faz isso para versões com pré-release).
    u.allowPrerelease = /-/.test(app.getVersion());
    if (useTest) u.setFeedURL({ provider: 'generic', url: testFeed! });
    u.on('download-progress', (p) => {
      this.set({ progress: { percent: p.percent, transferred: p.transferred, total: p.total, bytesPerSecond: p.bytesPerSecond } });
    });
    u.on('error', (e) => {
      this.log.error('electron-updater', e);
      if (this.state.status === 'ready') this.installFailed(e);
    });
    this.updater = u;
  }

  private installFailed(e: unknown) {
    void this.deps.studio.setUpdatePrefs({ pendingInstall: null });
    if (this.updater) this.updater.autoInstallOnAppQuit = false;
    this.set({ status: 'error', installOnQuit: false, error: { kind: 'install', message: errorText('install', e) } });
  }

  get(): UpdateState {
    return this.state;
  }

  private set(patch: Partial<UpdateState>) {
    this.state = { ...this.state, ...patch };
    this.deps.emit(this.state);
  }

  private prefs(): UpdatePrefs {
    return this.deps.studio.appSettings().updates;
  }

  /** Na abertura: resolve a instalação pendente da sessão anterior e agenda a verificação automática. */
  async startup(): Promise<void> {
    const prefs = this.prefs();
    const outcome = pendingInstallOutcome(app.getVersion(), prefs);
    if (outcome !== 'none') {
      if (outcome === 'failed') {
        this.log.warn(`instalação pendente de ${prefs.pendingInstall?.version} não concluída`);
        this.set({ previousInstallFailed: prefs.pendingInstall!.version });
      }
      await this.deps.studio.setUpdatePrefs({ pendingInstall: null });
    }
    if (this.updater && prefs.checkOnStartup) setTimeout(() => void this.check(false), STARTUP_DELAY_MS);
  }

  async check(manual: boolean): Promise<UpdateState> {
    if (!this.updater) return this.state;
    if (['checking', 'downloading', 'verifying'].includes(this.state.status)) return this.state;
    this.set({ status: 'checking', error: null });
    try {
      const r = await withTimeout(this.updater.checkForUpdates(), CHECK_TIMEOUT_MS);
      const info = (r?.updateInfo ?? null) as FeedInfo | null;
      const now = new Date().toISOString();
      if (!info || !shouldOfferUpdate(app.getVersion(), info.version, this.prefs(), manual)) {
        this.info = null;
        this.set({ status: 'up-to-date', available: null, lastCheckAt: now });
        return this.state;
      }
      this.info = info;
      const exe = info.files?.find((f) => f.url.toLowerCase().endsWith('.exe'));
      this.set({
        status: 'available',
        lastCheckAt: now,
        available: {
          version: info.version,
          notes: releaseNotesText(info.releaseNotes, app.getVersion()),
          date: info.releaseDate ?? null,
          sizeBytes: exe?.size ?? null,
          pageUrl: `${RELEASES_PAGE}/tag/v${info.version}`,
        },
        prompt: !manual && !this.dismissed,
      });
    } catch (e) {
      const kind = classifyUpdateError(e);
      this.log.warn(`verificação falhou (${kind})`, e);
      // Verificação automática sem rede: silenciosa (volta a 'idle'); manual: mostra o motivo.
      this.set(manual ? { status: 'error', error: { kind, message: errorText(kind, e) } } : { status: 'idle' });
    }
    return this.state;
  }

  async download(): Promise<UpdateState> {
    const u = this.updater;
    const info = this.info;
    if (!u || !info || this.state.portable || !['available', 'error'].includes(this.state.status)) return this.state;
    this.set({ status: 'downloading', error: null, progress: { percent: 0, transferred: 0, total: this.state.available?.sizeBytes ?? 0, bytesPerSecond: 0 }, prompt: false });
    let files: string[];
    try {
      files = await u.downloadUpdate();
    } catch (e) {
      const kind = classifyUpdateError(e) === 'offline' ? 'offline' : 'download';
      this.log.error('download falhou', e);
      this.set({ status: 'error', progress: null, error: { kind, message: errorText(kind === 'offline' ? 'offline' : 'download', e) } });
      return this.state;
    }
    this.set({ status: 'verifying', progress: null });
    const exe = info.files?.find((f) => f.url.toLowerCase().endsWith('.exe'));
    const filePath = files.find((f) => f.toLowerCase().endsWith('.exe'));
    const check =
      exe && filePath
        ? await checkDownloadedUpdate({ publicKey: this.publicKey, filePath, file: exe.url, version: info.version, expectedSha512: exe.sha512, signature: info.ycsSignature })
        : ({ ok: false, reason: 'no-signature' } as const);
    if (!check.ok) {
      this.log.error(`assinatura recusada: ${check.reason} (${info.version})`);
      for (const f of files) rmSync(f, { force: true });
      this.set({ status: 'error', error: { kind: 'signature', message: errorText('signature') } });
      return this.state;
    }
    this.log.info(`atualização ${info.version} baixada e verificada`);
    this.set({ status: 'ready' });
    return this.state;
  }

  async install(mode: 'now' | 'on-quit'): Promise<UpdateState> {
    const u = this.updater;
    if (!u || this.state.status !== 'ready' || !this.info) return this.state;
    // Gravado antes: se o instalador falhar, a próxima abertura avisa.
    await this.deps.studio.setUpdatePrefs({ pendingInstall: { version: this.info.version, from: app.getVersion(), at: new Date().toISOString() } });
    if (mode === 'on-quit') {
      u.autoInstallOnAppQuit = true;
      this.set({ installOnQuit: true });
      return this.state;
    }
    this.log.info(`instalando ${this.info.version} agora`);
    // Não silencioso: o instalador assistido pula as páginas no modo atualização e mostra o progresso.
    // Falhas ao iniciar o instalador chegam pelo evento 'error' (ver constructor).
    setImmediate(() => {
      try {
        u.quitAndInstall(false, true);
      } catch (e) {
        this.installFailed(e);
      }
    });
    return this.state;
  }

  async postpone(): Promise<UpdateState> {
    this.dismissed = true;
    this.set({ prompt: false });
    return this.state;
  }

  async skip(version: string): Promise<UpdateState> {
    await this.deps.studio.setUpdatePrefs({ skippedVersion: String(version) });
    this.dismissed = true;
    this.info = null;
    this.set({ status: this.updater ? 'idle' : this.state.status, available: null, prompt: false });
    return this.state;
  }

  async setAutoCheck(enabled: boolean): Promise<UpdateState> {
    await this.deps.studio.setUpdatePrefs({ checkOnStartup: enabled === true });
    this.set({ checkOnStartup: enabled === true });
    return this.state;
  }
}
