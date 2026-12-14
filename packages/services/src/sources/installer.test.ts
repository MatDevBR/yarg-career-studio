import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { installFileName, parseEncoreResponse, setLocale, type RemoteChart } from '@ycs/core';
import ttfaf from '../../../core/src/sources/fixtures/encore-ttfaf.json' with { type: 'json' };
import { buildSng } from '../../../core/src/sources/testing/buildSng.ts';
import { ChartInstaller, InstallError, type GetFetch } from './installer.ts';
import { DownloadQueue, type DownloadJob } from './downloadQueue.ts';

const CHARTS = parseEncoreResponse(ttfaf).charts;
const chart = (i = 0, over: Partial<RemoteChart> = {}): RemoteChart => ({ ...CHARTS[i]!, ...over });
const SNG = buildSng({ metadata: { name: 'Through the Fire and Flames', artist: 'DragonForce', charter: '<color=#ffa500>Neversoft</color>', icon: 'gh3' } });
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

type Call = { url: string; init: Parameters<GetFetch>[1] };
function serve(make: (url: string, call: number) => Response | Error): { fetch: GetFetch; calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    fetch: async (url, init) => {
      calls.push({ url, init });
      const r = make(url, calls.length);
      if (r instanceof Error) throw r;
      return r;
    },
  };
}
const file = (bytes: Uint8Array, headers: Record<string, string> = {}) => new Response(bytes, { status: 200, headers: { 'content-length': String(bytes.length), ...headers } });

/** Corpo que entrega um pedaço e depois fica parado até `release` (ou para sempre). */
function stalled(first: Uint8Array) {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const body = new ReadableStream<Uint8Array>({
    async pull(ctrl) {
      if (first.length) {
        ctrl.enqueue(first);
        first = new Uint8Array();
        return;
      }
      await gate;
      ctrl.close();
    },
  });
  return { body, release };
}

let root: string;
let dest: string;
let manifestPath: string;
const make = (f: GetFetch, extra: Partial<ConstructorParameters<typeof ChartInstaller>[0]> = {}) =>
  new ChartInstaller({ manifestPath, userAgent: 'YARG-Career-Studio/test', fetch: f, protectedRoots: [], diskMarginBytes: 0, ...extra });
const leftovers = () => readdirSync(dest).filter((n) => n.includes('.partial') || n.includes('.tmp-'));
async function failure(p: Promise<unknown>): Promise<InstallError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(InstallError);
    return e as InstallError;
  }
  throw new Error('esperava erro');
}

beforeAll(() => setLocale('pt-BR'));
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ycs-install-'));
  dest = join(root, 'Songs');
  mkdirSync(dest);
  manifestPath = join(root, 'data', 'sources', 'installs.json');
  mkdirSync(join(root, 'data', 'sources'), { recursive: true });
});

describe('ChartInstaller', () => {
  it('baixa, valida, dá o nome final e registra no manifesto', async () => {
    const s = serve(() => file(SNG));
    const progress: number[] = [];
    const out = await make(s.fetch).install(chart(), dest, { onProgress: (r) => progress.push(r) });
    expect(out.status).toBe('installed');
    if (out.status !== 'installed') return;
    const name = installFileName(CHARTS[0]!);
    expect(readdirSync(dest)).toEqual([name]);
    expect(sha(readFileSync(join(dest, name)))).toBe(sha(SNG));
    expect(out.record).toMatchObject({ chartId: CHARTS[0]!.chartId, sha256: sha(SNG), size: SNG.length, path: join(dest, name), noVideo: false });
    expect(out.record.song).toEqual({ name: 'Through the Fire and Flames', artist: 'DragonForce', charter: '<color=#ffa500>Neversoft</color>', source: 'gh3' });
    expect(JSON.parse(readFileSync(manifestPath, 'utf8')).installs).toHaveLength(1);
    expect(progress.at(-1)).toBe(SNG.length);
    expect(s.calls[0]!.url).toBe(CHARTS[0]!.downloadUrl);
    expect(s.calls[0]!.init).toMatchObject({ method: 'GET', redirect: 'error', headers: { 'User-Agent': 'YARG-Career-Studio/test' } });
  });

  it('subpasta da campanha: cria, instala dentro e não baixa de novo o que já existe em outra pasta', async () => {
    const s = serve(() => file(SNG));
    const out = await make(s.fetch).install(chart(), dest, { subDir: 'Rock Band 3' });
    expect(out.status).toBe('installed');
    const name = installFileName(CHARTS[0]!);
    expect(readdirSync(dest)).toEqual(['Rock Band 3']);
    expect(readdirSync(join(dest, 'Rock Band 3'))).toEqual([name]);
    if (out.status === 'installed') expect(out.record.path).toBe(join(dest, 'Rock Band 3', name));
    // Mesma chart pedida por outra campanha: "já instalada", sem criar pasta vazia.
    const again = await make(s.fetch).install(chart(), dest, { subDir: 'Guitar Hero III' });
    expect(again).toMatchObject({ status: 'already', path: join(dest, 'Rock Band 3', name) });
    expect(readdirSync(dest)).toEqual(['Rock Band 3']);
  });

  it('subpasta da campanha: falha não deixa pasta vazia; pasta do usuário é mantida; nomes inválidos e arquivos no lugar são recusados', async () => {
    expect((await failure(make(serve(() => new Response('x', { status: 404 })).fetch).install(chart(), dest, { subDir: 'Nova' }))).kind).toBe('not-found');
    expect(readdirSync(dest)).toEqual([]);
    mkdirSync(join(dest, 'Minha'));
    await failure(make(serve(() => new Response('x', { status: 404 })).fetch).install(chart(), dest, { subDir: 'Minha' }));
    expect(existsSync(join(dest, 'Minha'))).toBe(true);
    const s = serve(() => file(SNG));
    for (const bad of ['..', '../fora', 'a/b', 'C:\\x', 'nome.']) expect((await failure(make(s.fetch).install(chart(), dest, { subDir: bad }))).kind, bad).toBe('no-dir');
    writeFileSync(join(dest, 'Arquivo'), 'x');
    expect((await failure(make(s.fetch).install(chart(), dest, { subDir: 'Arquivo' }))).kind).toBe('no-dir');
    expect(s.calls).toHaveLength(0);
    expect(existsSync(join(root, 'fora'))).toBe(false);
  });

  it('noVideo usa o arquivo sem vídeo só quando ele existe', async () => {
    const md5 = CHARTS[0]!.md5;
    const s = serve(() => file(SNG));
    await make(s.fetch).install(chart(0, { downloadNoVideoUrl: `https://files.enchor.us/${md5}_novideo.sng` }), dest, { noVideo: true });
    await make(s.fetch).install(chart(1), dest, { noVideo: true });
    expect(s.calls.map((c) => c.url)).toEqual([`https://files.enchor.us/${md5}_novideo.sng`, CHARTS[1]!.downloadUrl]);
  });

  it('recusa URL fora da lista, pasta do YARG e pasta inexistente sem chegar à rede', async () => {
    const s = serve(() => file(SNG));
    expect((await failure(make(s.fetch).install(chart(0, { downloadUrl: 'https://evil.example/x.sng' }), dest))).kind).toBe('not-allowed');
    expect((await failure(make(s.fetch, { protectedRoots: [realpathSync.native(root).toLowerCase()] }).install(chart(), dest))).kind).toBe('protected-path');
    expect((await failure(make(s.fetch).install(chart(), join(root, 'nao-existe')))).kind).toBe('no-dir');
    expect((await failure(make(s.fetch).install(chart(), 'relativa'))).kind).toBe('no-dir');
    expect(s.calls).toHaveLength(0);
  });

  it('erros do servidor e arquivos ruins não deixam sobras', async () => {
    const cases: [Response, string][] = [
      [new Response('x', { status: 404 }), 'not-found'],
      [new Response('x', { status: 500 }), 'http'],
      [file(SNG, { 'content-length': String(SNG.length + 10) }), 'truncated'],
      [file(new TextEncoder().encode('<html>não é sng, é uma página de erro qualquer</html>')), 'invalid-file'],
      [file(buildSng({ files: { 'song.ogg': 'a' } })), 'invalid-file'],
    ];
    for (const [res, kind] of cases) {
      expect((await failure(make(serve(() => res).fetch).install(chart(), dest))).kind, kind).toBe(kind);
      expect(readdirSync(dest)).toEqual([]);
    }
    expect(existsSync(manifestPath)).toBe(false);
  });

  it('limite de tamanho: pelo Content-Length e durante o download', async () => {
    expect((await failure(make(serve(() => file(SNG)).fetch, { maxBytes: 10 }).install(chart(), dest))).kind).toBe('too-large');
    const noLen = () => new Response(new ReadableStream({ start: (c) => (c.enqueue(SNG), c.close()) }), { status: 200 });
    expect((await failure(make(serve(noLen).fetch, { maxBytes: 10 }).install(chart(), dest))).kind).toBe('too-large');
    expect(readdirSync(dest)).toEqual([]);
  });

  it('sem espaço em disco: recusa antes de gravar', async () => {
    const huge = new Response(SNG, { status: 200, headers: { 'content-length': String(SNG.length) } });
    expect((await failure(make(serve(() => huge).fetch, { diskMarginBytes: Number.MAX_SAFE_INTEGER }).install(chart(), dest))).kind).toBe('no-space');
    expect(readdirSync(dest)).toEqual([]);
  });

  it('cancelar no meio do download apaga o parcial', async () => {
    const st = stalled(SNG.subarray(0, 20));
    const ac = new AbortController();
    const p = failure(make(serve(() => new Response(st.body, { status: 200 })).fetch).install(chart(), dest, { signal: ac.signal, onProgress: () => ac.abort() }));
    expect((await p).kind).toBe('cancelled');
    st.release();
    expect(readdirSync(dest)).toEqual([]);
  });

  it('download parado: tempo esgotado e nada sobra', async () => {
    const st = stalled(SNG.subarray(0, 20));
    const e = await failure(make(serve(() => new Response(st.body, { status: 200 })).fetch, { idleTimeoutMs: 50 }).install(chart(), dest));
    expect(e.kind).toBe('timeout');
    st.release();
    expect(leftovers()).toEqual([]);
    expect(readdirSync(dest)).toEqual([]);
  });

  it('rede caiu: erro "network"', async () => {
    expect((await failure(make(serve(() => new TypeError('fetch failed')).fetch).install(chart(), dest))).kind).toBe('network');
  });

  it('nunca sobrescreve: mesmo conteúdo = "já instalada"; conteúdo diferente = (2)', async () => {
    const inst = make(serve(() => file(SNG)).fetch);
    const a = await inst.install(chart(), dest);
    const b = await inst.install(chart(), dest);
    expect(b.status).toBe('already');
    expect(readdirSync(dest)).toHaveLength(1);

    const other = buildSng({ metadata: { name: 'TTFAF', artist: 'DragonForce' } });
    const c = await make(serve(() => file(other)).fetch).install(chart(), dest);
    expect(c.status).toBe('installed');
    expect(readdirSync(dest)).toHaveLength(2);
    if (a.status === 'installed' && c.status === 'installed') {
      expect(c.record.path).toBe(a.record.path.replace(/\.sng$/, ' (2).sng'));
      expect(sha(readFileSync(a.record.path))).toBe(sha(SNG));
    }
  });

  it('arquivo do usuário com o mesmo nome e conteúdo: "já existe", sem entrar no manifesto', async () => {
    const name = installFileName(CHARTS[0]!);
    writeFileSync(join(dest, name), SNG);
    const out = await make(serve(() => file(SNG)).fetch).install(chart(), dest);
    expect(out).toEqual({ status: 'already', path: join(dest, name), record: null });
    expect(existsSync(manifestPath)).toBe(false);
  });

  it('desfazer: apaga só se o arquivo ainda for o instalado', async () => {
    const inst = make(serve(() => file(SNG)).fetch);
    const out = await inst.install(chart(), dest);
    if (out.status !== 'installed') throw new Error('esperava instalada');
    writeFileSync(out.record.path, 'editado pelo usuário');
    expect(await inst.undo(out.record.id)).toBe('changed');
    expect(existsSync(out.record.path)).toBe(true);

    writeFileSync(out.record.path, SNG);
    expect(await inst.undo(out.record.id)).toBe('removed');
    expect(existsSync(out.record.path)).toBe(false);
    expect(await inst.list()).toEqual([]);
    expect(await inst.undo(out.record.id)).toBe('unknown');

    const again = await inst.install(chart(), dest);
    if (again.status !== 'installed') throw new Error('esperava instalada');
    const { rmSync } = await import('node:fs');
    rmSync(again.record.path);
    expect(await inst.undo(again.record.id)).toBe('missing');
    expect(await inst.list()).toEqual([]);
  });

  it('manifesto ilegível: não instala nem reescreve o histórico', async () => {
    writeFileSync(manifestPath, '{ quebrado');
    expect((await failure(make(serve(() => file(SNG)).fetch).install(chart(), dest))).kind).toBe('disk');
    expect(readFileSync(manifestPath, 'utf8')).toBe('{ quebrado');
    expect(readdirSync(dest)).toEqual([]);
  });

  it('duas instalações ao mesmo tempo da mesma chart: um arquivo só', async () => {
    const inst = make(serve(() => file(SNG)).fetch);
    const [a, b] = await Promise.all([inst.install(chart(), dest), inst.install(chart(), dest)]);
    expect([a.status, b.status].sort()).toEqual(['already', 'installed']);
    expect(readdirSync(dest)).toHaveLength(1);
    expect(await inst.list()).toHaveLength(1);
  });
});

describe('DownloadQueue', () => {
  const states = (jobs: DownloadJob[]) => jobs.map((j) => j.state);

  it('uma de cada vez, na ordem; mesma chart não entra duas vezes', async () => {
    let active = 0;
    let maxActive = 0;
    const f: GetFetch = async (url) => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return file(buildSng({ metadata: { name: url, artist: 'x' } }));
    };
    const q = new DownloadQueue(make(f));
    const a = q.add(chart(0), dest);
    expect(q.add(chart(0), dest)).toBe(a);
    q.add(chart(1), dest);
    await q.idle();
    expect(maxActive).toBe(1);
    expect(states(q.list())).toEqual(['done', 'done']);
    expect(readdirSync(dest)).toHaveLength(2);
  });

  it('queda de rede é repetida sozinha; erro de arquivo não', async () => {
    const s = serve((_u, n) => (n === 1 ? new TypeError('fetch failed') : file(SNG)));
    const q = new DownloadQueue(make(s.fetch), { retryDelayMs: 1 });
    q.add(chart(0), dest);
    await q.idle();
    expect(q.list()[0]).toMatchObject({ state: 'done', attempts: 2, error: null });

    const bad = serve(() => new Response('x', { status: 404 }));
    const q2 = new DownloadQueue(make(bad.fetch), { retryDelayMs: 1 });
    q2.add(chart(1), dest);
    await q2.idle();
    expect(q2.list()[0]).toMatchObject({ state: 'failed', attempts: 1, error: { kind: 'not-found' } });
    expect(bad.calls).toHaveLength(1);
  });

  it('desiste depois das novas tentativas e permite "tentar de novo"', async () => {
    let down = true;
    const q = new DownloadQueue(make(serve(() => (down ? new TypeError('fetch failed') : file(SNG))).fetch), { retries: 2, retryDelayMs: 1 });
    const id = q.add(chart(0), dest);
    await q.idle();
    expect(q.list()[0]).toMatchObject({ state: 'failed', attempts: 3, error: { kind: 'network' } });
    down = false;
    expect(q.retry(id)).toBe(true);
    await q.idle();
    expect(q.list()[0]!.state).toBe('done');
  });

  it('cancelar: na fila e em andamento, sem sobras', async () => {
    const st = stalled(SNG.subarray(0, 20));
    const q = new DownloadQueue(make(serve(() => new Response(st.body, { status: 200 })).fetch));
    const a = q.add(chart(0), dest);
    const b = q.add(chart(1), dest);
    expect(q.cancel(b)).toBe(true);
    await new Promise((r) => setTimeout(r, 20));
    expect(q.cancel(a)).toBe(true);
    await q.idle();
    st.release();
    expect(states(q.list())).toEqual(['cancelled', 'cancelled']);
    expect(readdirSync(dest)).toEqual([]);
    q.clearFinished();
    expect(q.list()).toEqual([]);
  });

  it('avisa as mudanças para a interface', async () => {
    const seen: string[] = [];
    const q = new DownloadQueue(make(serve(() => file(SNG)).fetch), { onChange: (jobs) => seen.push(jobs.map((j) => j.state).join(',')) });
    q.add(chart(0), dest);
    await q.idle();
    expect(seen[0]).toBe('queued');
    expect(seen).toContain('downloading');
    expect(seen.at(-1)).toBe('done');
  });
});
