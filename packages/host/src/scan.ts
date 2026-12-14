/**
 * Varredura SOMENTE LEITURA de pastas de músicas, com a descoberta do YARG.Core
 * (CacheHandler.ScanIniEntry @ 0ddc666):
 *  - pasta com song.ini + notes.mid/.midi/.chart → música "ini"; subpastas não são varridas;
 *  - pasta "songs" com songs.dta → CON extraído;
 *  - demais arquivos: .sng por extensão, ou CON/LIVE/PIRS pela assinatura.
 * Nenhum arquivo é modificado.
 */
import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync, readdirSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import {
  isStfsMagic,
  metadataFromSng,
  metadataFromSongIni,
  openStfs,
  parseSongsDta,
  readStfsFile,
  type RandomAccess,
  type ScanError,
  type ScanResult,
  type ScannedSong,
} from '@ycs/core';
import { yargDataDirs } from './index.ts';
import { tx } from '@ycs/core';

const CHART_FILES = ['notes.mid', 'notes.midi', 'notes.chart'];
// Como o YARG, qualquer arquivo fora de pastas ini é testado pela assinatura (CON/LIVE/PIRS),
// independentemente da extensão — há CONs salvos com nomes como "Novo atalho.lnk".


function fileReader(path: string): { io: RandomAccess; close: () => void } {
  const fd = openSync(path, 'r');
  const size = fstatSync(fd).size;
  return {
    io: {
      size,
      read(offset, length) {
        const len = Math.max(0, Math.min(length, size - offset));
        const buf = Buffer.alloc(len);
        let got = 0;
        while (got < len) {
          const n = readSync(fd, buf, got, len - got, offset + got);
          if (n === 0) break;
          got += n;
        }
        return new Uint8Array(buf.buffer, buf.byteOffset, got);
      },
    },
    close: () => closeSync(fd),
  };
}

export interface ScanProgress {
  (info: { folders: number; songs: number; current: string }): void;
}

export function scanSongFolders(roots: string[], onProgress?: ScanProgress): ScanResult {
  const songs: ScannedSong[] = [];
  const errors: ScanError[] = [];
  const stats = { ini: 0, sng: 0, con: 0, conExtracted: 0, uncertain: 0 };
  let folders = 0;

  const add = (s: ScannedSong) => {
    songs.push(s);
    if (s.uncertain) stats.uncertain++;
  };

  const walk = (dir: string, depth: number) => {
    if (depth > 24) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      errors.push({ path: dir, message: (err as Error).message });
      return;
    }
    folders++;
    if (onProgress && folders % 25 === 0) onProgress({ folders, songs: songs.length, current: dir });
    const files = new Map(entries.filter((e) => e.isFile()).map((e) => [e.name.toLowerCase(), e.name]));

    if (files.has('song.ini')) {
      const chart = CHART_FILES.find((c) => files.has(c));
      if (chart) {
        try {
          const ini = readFileSync(join(dir, files.get('song.ini')!));
          const chartBytes = chart === 'notes.chart' ? readFileSync(join(dir, files.get(chart)!)) : undefined;
          const meta = metadataFromSongIni(new Uint8Array(ini), chartBytes ? new Uint8Array(chartBytes) : undefined);
          if (meta) {
            add({ ...meta, format: 'ini', path: join(dir, files.get('song.ini')!) });
            stats.ini++;
          }
        } catch (err) {
          errors.push({ path: dir, message: (err as Error).message });
        }
        return; // o YARG não desce em subpastas de uma música ini
      }
    }

    if (basename(dir).toLowerCase() === 'songs' && files.has('songs.dta')) {
      const p = join(dir, files.get('songs.dta')!);
      try {
        for (const s of parseSongsDta(new Uint8Array(readFileSync(p)))) {
          add({ ...s, format: 'con-extracted', path: p });
          stats.conExtracted++;
        }
      } catch (err) {
        errors.push({ path: p, message: (err as Error).message });
      }
      return;
    }

    for (const e of entries) {
      if (!e.isFile()) continue;
      const p = join(dir, e.name);
      const ext = extname(e.name).toLowerCase();
      let reader: ReturnType<typeof fileReader> | null = null;
      try {
        reader = fileReader(p);
        const head = reader.io.read(0, 6);
        if (ext === '.sng') {
          const meta = metadataFromSng(reader.io);
          if (meta) {
            add({ ...meta, format: 'sng', path: p });
            stats.sng++;
          }
        } else if (isStfsMagic(head)) {
          const pkg = openStfs(reader.io);
          const dta = readStfsFile(reader.io, pkg, 'songs/songs.dta');
          if (!dta) {
            errors.push({ path: p, message: tx('Pacote CON sem songs/songs.dta.', 'CON package without songs/songs.dta.') });
          } else {
            for (const s of parseSongsDta(dta)) {
              add({ ...s, format: 'con', path: p });
              stats.con++;
            }
          }
        }
      } catch (err) {
        errors.push({ path: p, message: (err as Error).message });
      } finally {
        reader?.close();
      }
    }
    for (const e of entries) if (e.isDirectory()) walk(join(dir, e.name), depth + 1);
  };

  for (const r of roots) {
    if (existsSync(r)) walk(r, 0);
    else errors.push({ path: r, message: tx('Pasta não encontrada.', 'Folder not found.') });
  }
  return { roots, scannedAt: new Date().toISOString(), songs, errors, stats };
}

/** SOMENTE LEITURA: pastas de músicas configuradas no YARG (settings.json → SongFolders). */
export function readYargSongFolders(env: NodeJS.ProcessEnv = process.env): { channel: string; folders: string[] }[] {
  const out: { channel: string; folders: string[] }[] = [];
  for (const { channel, dir } of yargDataDirs(env)) {
    const p = join(dir, 'settings.json');
    if (!existsSync(p)) continue;
    try {
      const parsed = JSON.parse(readFileSync(p, 'utf8').replace(/^﻿/, '')) as { SongFolders?: unknown };
      const folders = Array.isArray(parsed.SongFolders) ? parsed.SongFolders.filter((f): f is string => typeof f === 'string') : [];
      out.push({ channel, folders });
    } catch {
      /* settings ilegível: ignora */
    }
  }
  return out;
}
