import { describe, expect, it } from 'vitest';
import type { ChartResultDTO, ChartSearchDTO } from '@ycs/services';
import { batchOutcome, batchPick, stopsBatch } from './batch';

const res = (chartId: number, o: Partial<ChartResultDTO> = {}): ChartResultDTO => ({
  chartId,
  title: 'Song',
  artist: 'Band',
  album: null,
  year: null,
  charter: 'C',
  lengthMs: null,
  hasVideo: false,
  origin: null,
  originMatch: false,
  confidence: 'high',
  support: 'yes',
  difficulties: ['expert'],
  instruments: ['guitar'],
  drumType: null,
  hasVocals: null,
  reasons: [],
  owned: null,
  preselected: false,
  pageUrl: 'https://www.enchor.us/chart/x',
  shared: null,
  ...o,
});
const search = (results: ChartResultDTO[]): ChartSearchDTO => ({
  query: 'Song Band',
  want: { title: 'Song', artist: 'Band', instrument: 'guitar' },
  found: results.length,
  results,
  excluded: [],
  rhythmVerse: { url: 'https://rhythmverse.co/songfiles/game/ch', copyText: 'Band - Song' },
  hint: null,
});

describe('revisão em lote', () => {
  it('marca só a melhor de confiança alta', () => {
    const r = search([res(1, { preselected: true }), res(2)]);
    expect(batchOutcome(r)).toBe('pick');
    expect(batchPick(r)).toBe(1);
  });

  it('confiança média pede escolha e nada vem marcado', () => {
    const r = search([res(1, { confidence: 'medium' }), res(2, { confidence: 'low' })]);
    expect(batchOutcome(r)).toBe('choose');
    expect(batchPick(r)).toBeNull();
  });

  it('não marca o que já está instalado ou na biblioteca', () => {
    expect(batchOutcome(search([res(1, { preselected: true, owned: 'installed' })]))).toBe('owned');
    expect(batchPick(search([res(1, { preselected: true, owned: 'same-chart' })]))).toBeNull();
    // "Outra versão" não impede: a música da campanha ainda falta.
    expect(batchPick(search([res(1, { preselected: true, owned: 'other-version' })]))).toBe(1);
  });

  it('sem resultados', () => {
    expect(batchOutcome(search([]))).toBe('none');
    expect(batchPick(search([]))).toBeNull();
  });

  it('limite do serviço e rede param o lote; os outros erros não', () => {
    expect(stopsBatch('rate')).toBe(true);
    expect(stopsBatch('busy')).toBe(true);
    expect(stopsBatch('network')).toBe(true);
    expect(stopsBatch('too-broad')).toBe(false);
    expect(stopsBatch(undefined)).toBe(false);
  });
});
