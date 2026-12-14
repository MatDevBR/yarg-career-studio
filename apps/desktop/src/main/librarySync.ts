/**
 * Acompanha o songs.json importado: quando o YARG salva o "Export Songs" por cima do mesmo arquivo,
 * a biblioteca é recarregada sozinha. Só LÊ o arquivo (a cópia fica na pasta do app).
 *
 * - `fs.watch` na PASTA do arquivo (salvar por cima pode trocar o arquivo; vigiar a pasta pega isso),
 *   filtrando pelo nome e com espera de 1,5 s para o YARG terminar de gravar.
 * - Checagem também quando a janela ganha foco (no máximo a cada 5 s), para vigias que falham
 *   (drives de rede, pastas sincronizadas).
 * - Um erro aqui nunca derruba o app.
 */
import { watch, type FSWatcher } from 'node:fs';
import { basename, dirname } from 'node:path';
import type { LibrarySyncResult, Studio } from '@ycs/services';

const DEBOUNCE_MS = 1500;
const FOCUS_MIN_INTERVAL_MS = 5000;

export class LibrarySync {
  private watcher: FSWatcher | null = null;
  private watching: string | null = null;
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<void> | null = null;
  private again = false;
  private lastFocusCheck = 0;

  constructor(
    private readonly studio: Studio,
    private readonly emit: (r: LibrarySyncResult) => void,
  ) {}

  /** (Re)liga o vigia no arquivo acompanhado atual. Chamar depois de importar ou desvincular. */
  refresh(): void {
    const path = this.studio.library.sourcePath;
    if (path === this.watching) return;
    this.stop();
    if (!path) return;
    const name = basename(path).toLowerCase();
    try {
      this.watcher = watch(dirname(path), { persistent: false }, (_event, file) => {
        if (!file || String(file).toLowerCase() === name) this.schedule();
      });
      this.watcher.on('error', () => this.stop());
      this.watching = path;
    } catch {
      /* pasta inacessível agora: o foco da janela ainda checa */
      this.watcher = null;
      this.watching = null;
    }
  }

  stop(): void {
    this.watcher?.close();
    this.watcher = null;
    this.watching = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Janela ganhou foco: checa (com intervalo mínimo) e religa o vigia se ele caiu. */
  onFocus(): void {
    const now = Date.now();
    if (now - this.lastFocusCheck < FOCUS_MIN_INTERVAL_MS) return;
    this.lastFocusCheck = now;
    this.refresh();
    void this.check();
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.check();
    }, DEBOUNCE_MS);
  }

  /** Uma checagem por vez; pedidos durante uma checagem viram mais uma no fim. */
  check(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      do {
        this.again = false;
        try {
          const r = await this.studio.syncLibrary();
          if (r.status === 'updated') this.emit(r);
        } catch {
          /* melhor esforço */
        }
      } while (this.again);
    })().finally(() => {
      this.running = null;
    });
    return this.running;
  }
}
