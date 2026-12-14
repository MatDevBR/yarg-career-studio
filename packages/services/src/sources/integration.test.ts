import { beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { allSongs, identityOf, manualTupleIdentity, setLocale, wantFromTemplateSong, type TemplateSong } from '@ycs/core';
import ttfaf from '../../../core/src/sources/fixtures/encore-ttfaf.json' with { type: 'json' };
import { buildSng } from '../../../core/src/sources/testing/buildSng.ts';
import { Studio } from '../studio.ts';
import type { PostFetch } from './provider.ts';
import type { GetFetch } from './installer.ts';

const CATALOG = join(import.meta.dirname, '..', '..', '..', '..', 'catalog', 'games');
const GH3 = JSON.parse(readFileSync(join(CATALOG, 'guitar-hero', 'gh3-legends-of-rock.json'), 'utf8'));
const RUBY: TemplateSong = { aliases: { titles: [], artists: [] }, version: null, year: null, originalArtist: null, ...GH3.careers[0].tiers.flatMap((t: { songs: unknown[] }) => t.songs).find((s: { id: string }) => s.id === 'ruby') };
const MD5 = 'f'.repeat(32);
const CHARTER_RICH = '<color=#ffa500>Neversoft</color>';

/** Resposta do Encore com uma chart de Ruby (base: um item real da fixture, só metadados). */
const encoreRuby = { found: 1, out_of: 1, page: 1, data: [{ ...ttfaf.data[0], chartId: 999001, md5: MD5, name: 'Ruby', artist: 'Kaiser Chiefs', charter: 'Neversoft', hasVideoBackground: false, album: 'Yours Truly, Angry Mob', year: '2007' }] };
const rubySng = buildSng({ metadata: { name: 'Ruby', artist: 'Kaiser Chiefs', charter: CHARTER_RICH, icon: 'gh3' } });

function writeLibrary(dir: string, extra: object[] = []): string {
  const rows: object[] = [];
  for (const t of GH3.careers[0].tiers) for (const s of t.songs) if (s.id !== 'ruby') rows.push({ Name: s.title, Artist: s.artist, Charter: 'Tester', chartsAvailable: 16 });
  rows.push(...extra);
  const file = join(dir, `songs-${rows.length}.json`);
  writeFileSync(file, JSON.stringify(rows));
  return file;
}

describe('Fontes de charts integradas à biblioteca (pasta temporária, rede simulada)', () => {
  let root: string;
  let songs: string;
  let studio: Studio;
  const apiCalls: string[] = [];
  const fileCalls: string[] = [];

  beforeAll(async () => {
    setLocale('pt-BR');
    root = mkdtempSync(join(tmpdir(), 'ycs-sources-'));
    songs = join(root, 'Songs');
    mkdirSync(songs);
    const apiFetch: PostFetch = async (url) => (apiCalls.push(url), new Response(JSON.stringify(encoreRuby), { status: 200 }));
    const fileFetch: GetFetch = async (url) => (fileCalls.push(url), new Response(rubySng, { status: 200, headers: { 'content-length': String(rubySng.length) } }));
    studio = await Studio.open(root, { yargEnv: { USERPROFILE: join(root, 'sem-yarg') }, catalogDir: CATALOG, appVersion: '0.4.0-test', sourcesApiFetch: apiFetch, sourcesFileFetch: fileFetch });
    await studio.importLibrary(writeLibrary(root));
    for (const e of studio.library.snapshot!.entries) await studio.mappings.set({ chartKey: e.key, identity: manualTupleIdentity(e, 'customs'), provenance: { kind: 'user-manual', note: 'teste' } });
  });

  let projectId = '';
  const rubyInEditor = async () => (await studio.getProject(projectId)).tiers.flatMap((t) => t.songs).find((s) => s.artist === 'Kaiser Chiefs')!;
  const rubyCheck = () => studio.catalog.check('gh3-legends-of-rock', 'solo-guitar', 'guitar').tiers.flatMap((t) => t.songs).find((s) => s.id === 'ruby')!;

  it('antes: Ruby ausente; a busca classifica sem baixar nada', async () => {
    expect(rubyCheck().status).toBe('missing');
    const r = await studio.sources.search(wantFromTemplateSong(RUBY, 'guitar'));
    expect(r.query).toBe('Ruby Kaiser Chiefs');
    expect(r.ranked).toHaveLength(1);
    expect(r.ranked[0]).toMatchObject({ confidence: 'high', support: 'yes', owned: null });
    expect(fileCalls).toEqual([]);
    expect(existsSync(join(root, 'sources', 'installs.json'))).toBe(false);
  });

  it('depois de instalar: "instalada, aguardando o YARG", com a identidade lida do .sng', async () => {
    const r = await studio.sources.search(wantFromTemplateSong(RUBY, 'guitar'));
    studio.sources.enqueue(r.ranked[0]!.chart, songs);
    await studio.sources.settled();
    expect(fileCalls).toEqual([`https://files.enchor.us/${MD5}.sng`]);
    expect(studio.sources.installs()).toHaveLength(1);

    const ruby = rubyCheck();
    expect(ruby.status).toBe('found');
    expect(ruby.candidates[0]).toMatchObject({ pending: true, state: 'resolved', hasIdentity: true, fit: 'yes', charter: 'Neversoft' });
    expect(ruby.candidates[0]!.reasons.join(' ')).toMatch(/atualize as músicas no YARG/);
    expect(ruby.preselected).toBe(ruby.candidates[0]!.chartKey);

    // A busca agora mostra "já instalada".
    const again = await studio.sources.search(wantFromTemplateSong(RUBY, 'guitar'));
    expect(again.ranked[0]!.owned).toBe('installed');
  });

  it('a campanha criada usa a SongTuple do .sng (rich text e Source preservados) e avisa antes de jogar', async () => {
    const input = { templateId: 'gh3-legends-of-rock', careerId: 'solo-guitar', instrument: 'guitar' as const, mode: 'adapted' as const, choices: {}, skip: [] };
    const p = studio.catalog.preview(input);
    expect(p.warnings[0]).toMatch(/1 música\(s\) acabaram de ser instaladas/);
    expect(p.omitted.map((o) => o.title)).not.toContain('Ruby');
    const vm = await studio.catalogCreate(input);
    const session = await studio.projects.get(vm.summary.id);
    const ids = allSongs(session.doc.raw).map((l) => identityOf(l.song));
    expect(ids).toContainEqual({ Identifier: 'SongTuple', SongTuple: { Artist: 'Kaiser Chiefs', Title: 'Ruby', Source: 'gh3', Charter: CHARTER_RICH } });

    // Editor: a música resolve pela chart instalada e aparece como pendente; a tela Biblioteca não a lista.
    projectId = vm.summary.id;
    const song = await rubyInEditor();
    expect(song).toMatchObject({ state: 'resolved', pending: true });
    expect(song.reasons.join(' ')).toMatch(/atualize as músicas no YARG antes de jogar/);
    expect(studio.getLibrary().charts.some((c) => c.key.startsWith('install:'))).toBe(false);
  });

  it('exportar antes do songs.json novo: libera com aviso, igual ao que a Revisão mostra', async () => {
    const vm = await studio.getProject(projectId);
    const out = join(root, 'out', 'gh3.preset');
    mkdirSync(join(root, 'out'), { recursive: true });
    const r = await studio.exportProject(projectId, out);
    expect(r.blockers).toEqual([]);
    expect(r.ok).toBe(true);
    expect(existsSync(out)).toBe(true);
    expect(r.warnings.join(' ')).toMatch(/Ruby.*ainda não vista pelo YARG/);
    // O diálogo (Revisão) e a exportação concordam.
    expect(vm.readiness.canExport).toBe(true);
    expect(vm.readiness.blockers).toEqual(r.blockers);
    expect(vm.readiness.warnings.join(' ')).toMatch(/Ruby.*ainda não vista pelo YARG/);
  });

  it('songs.json reexportado com a chart: a entrada provisória some e a identidade continua a do .sng', async () => {
    await studio.importLibrary(writeLibrary(root, [{ Name: 'Ruby', Artist: 'Kaiser Chiefs', Charter: 'Neversoft', chartsAvailable: 16 }]));
    expect(studio.sources.provisional()).toEqual([]);
    const ruby = rubyCheck();
    expect(ruby.status).toBe('found');
    expect(ruby.candidates).toHaveLength(1);
    expect(ruby.candidates[0]).toMatchObject({ pending: false, state: 'resolved', hasIdentity: true });
    expect(await rubyInEditor()).toMatchObject({ state: 'resolved', pending: false });
  });

  it('desfazer remove o arquivo e a música volta a faltar', async () => {
    await studio.importLibrary(writeLibrary(root));
    const [rec] = studio.sources.installs();
    expect(await studio.sources.undo(rec!.id)).toBe('removed');
    expect(existsSync(rec!.path)).toBe(false);
    expect(rubyCheck().status).toBe('missing');
    expect(await rubyInEditor()).toMatchObject({ state: 'unresolved', pending: false });
  });
});
