import { describe, expect, it } from 'vitest';
import { buildChartHints, CHART_HINTS_FORMAT, ChartHintsError, hintRelation, parseChartHints, songTupleKey, type HintSource } from './share.ts';

const MD5 = 'a0ee1ae78e3fe474485b2f4ae6ce6253';
const MD5_NEW = 'b1ff2bf89f4ff585596c3f5bf7df7364';
const CH = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789+/_-AbC=';

const install = (over: Partial<HintSource> = {}): HintSource => ({
  provider: 'encore',
  chartId: 4242,
  md5: MD5,
  chartHash: CH,
  installedAt: '2026-12-10T10:00:00.000Z',
  song: { name: '<color=#f00>Ruby</color>', artist: 'Kaiser Chiefs', charter: 'Harmonix', source: 'customs' },
  remote: { title: 'Ruby', artist: 'Kaiser Chiefs', charter: 'Harmonix' },
  ...over,
});

const tuple = { Artist: 'Kaiser Chiefs', Title: '<color=#f00>Ruby</color>', Source: 'customs', Charter: 'Harmonix' };

describe('dicas de charts para compartilhar', () => {
  it('gera a dica só para músicas cuja chart foi instalada pelo app', () => {
    const f = buildChartHints('preset-1', [{ entryId: 'e1', tuple }, { entryId: 'e2', tuple: { ...tuple, Title: 'Outra' } }, { entryId: 'e3', tuple: null }], [install()]);
    expect(f).toEqual({
      format: CHART_HINTS_FORMAT,
      version: 1,
      presetId: 'preset-1',
      songs: [{ entryId: 'e1', provider: 'encore', chartId: 4242, md5: MD5, chartHash: CH, title: 'Ruby', artist: 'Kaiser Chiefs', charter: 'Harmonix' }],
    });
    // nada de caminhos nem textos com rich text do arquivo local
    expect(JSON.stringify(f)).not.toMatch(/color|path|\\\\/);
  });

  it('casa também pela identidade sem rich text e usa a instalação mais recente', () => {
    const older = install({ chartId: 1, md5: MD5_NEW, installedAt: '2026-12-01T00:00:00.000Z' });
    const plain = { ...tuple, Title: 'Ruby' };
    const f = buildChartHints(null, [{ entryId: 'e1', tuple: plain }], [install(), older]);
    expect(f.songs.map((s) => s.chartId)).toEqual([4242]);
  });

  it('dica importada só continua se a música ainda tem a mesma identidade; instalação vence', () => {
    const hint = { entryId: 'e1', provider: 'encore' as const, chartId: 7, md5: MD5_NEW, chartHash: null, title: 'Ruby', artist: 'Kaiser Chiefs', charter: 'X' };
    const stored = [{ hint, tupleKey: songTupleKey(tuple) }];
    expect(buildChartHints(null, [{ entryId: 'e1', tuple }], [], stored).songs).toEqual([hint]);
    expect(buildChartHints(null, [{ entryId: 'e1', tuple: { ...tuple, Charter: 'Outro' } }], [], stored).songs).toEqual([]);
    expect(buildChartHints(null, [{ entryId: 'e1', tuple }], [install()], stored).songs[0]!.chartId).toBe(4242);
  });

  it('lê o arquivo, valida cada item e pula os inválidos', () => {
    const good = { entryId: 'e1', provider: 'encore', chartId: 4242, md5: MD5, chartHash: CH, title: 'Ruby', artist: 'Kaiser Chiefs', charter: 'Harmonix', extra: 'ignorado' };
    const text = JSON.stringify({
      format: CHART_HINTS_FORMAT,
      version: 1,
      presetId: 'p',
      songs: [
        good,
        { ...good }, // repetido
        { ...good, entryId: 'e2', provider: 'rhythmverse' },
        { ...good, entryId: 'e3', chartId: -1 },
        { ...good, entryId: 'e4', title: '' },
        { ...good, entryId: 'e5', md5: '../../x', chartHash: 'curto' },
        'lixo',
      ],
    });
    const r = parseChartHints('﻿' + text);
    expect(r.skipped).toBe(5);
    expect(r.file.presetId).toBe('p');
    expect(r.file.songs).toEqual([
      { entryId: 'e1', provider: 'encore', chartId: 4242, md5: MD5, chartHash: CH, title: 'Ruby', artist: 'Kaiser Chiefs', charter: 'Harmonix' },
      { entryId: 'e5', provider: 'encore', chartId: 4242, md5: null, chartHash: null, title: 'Ruby', artist: 'Kaiser Chiefs', charter: 'Harmonix' },
    ]);
  });

  it('recusa o que não é um arquivo de dicas', () => {
    for (const bad of ['{', '[]', JSON.stringify({ format: 'outro', version: 1, songs: [] }), JSON.stringify({ format: CHART_HINTS_FORMAT, version: 2, songs: [] }), JSON.stringify({ format: CHART_HINTS_FORMAT, version: 1 }), 'x'.repeat(1_000_001)]) {
      expect(() => parseChartHints(bad)).toThrow(ChartHintsError);
    }
  });

  it('mesma chart, chart atualizada ou outra', () => {
    const hint = { chartId: 4242, md5: MD5, chartHash: CH };
    expect(hintRelation(hint, { chartId: 4242, md5: MD5, chartHash: null })).toBe('exact');
    expect(hintRelation(hint, { chartId: 9, md5: MD5_NEW, chartHash: CH })).toBe('exact');
    expect(hintRelation(hint, { chartId: 4242, md5: MD5_NEW, chartHash: null })).toBe('updated');
    expect(hintRelation(hint, { chartId: 9, md5: MD5_NEW, chartHash: null })).toBeNull();
    expect(hintRelation({ chartId: 1, md5: null, chartHash: null }, { chartId: 2, md5: MD5, chartHash: null })).toBeNull();
  });
});
