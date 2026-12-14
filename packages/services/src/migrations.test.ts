import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DataTooNewError, MigrationError, prepareDataDir, pruneBackups, type Migration } from './migrations.ts';
import { Studio } from './studio.ts';

function setup() {
  const base = mkdtempSync(join(tmpdir(), 'ycs-mig-'));
  const root = join(base, 'studio');
  const backupsDir = join(base, 'backups');
  const secrets = join(base, 'secrets.bin');
  return { base, root, backupsDir, secrets };
}

function seed(root: string) {
  mkdirSync(join(root, 'projects', 'p1', 'media'), { recursive: true });
  writeFileSync(join(root, 'projects', 'p1', 'preset.json'), '{"Name":"Minha campanha"}');
  writeFileSync(join(root, 'projects', 'p1', 'media', 'background.png'), 'png');
  writeFileSync(join(root, 'app-settings.json'), '{"locale":"en","futuro":true}');
}

const read = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
let clock = 0;
const now = () => new Date(Date.UTC(2026, 11, 12, 10, 0, clock++));

describe('pasta de dados: versão, backup e migração', () => {
  it('primeira execução: grava a versão, sem backup', async () => {
    const t = setup();
    const r = await prepareDataDir(t.root, { appVersion: '0.3.0-alpha.1', backupsDir: t.backupsDir, now });
    expect(r).toMatchObject({ firstRun: true, backupDir: null });
    expect(read(join(t.root, 'data-version.json'))).toMatchObject({ dataVersion: 1, lastAppVersion: '0.3.0-alpha.1' });
    expect(existsSync(t.backupsDir)).toBe(false);
  });

  it('pasta anterior ao versionamento: backup completo (com secrets.bin) e nada alterado', async () => {
    const t = setup();
    seed(t.root);
    writeFileSync(t.secrets, 'cifrado');
    const r = await prepareDataDir(t.root, { appVersion: '0.3.0-alpha.1', backupsDir: t.backupsDir, extraFiles: [t.secrets], now });
    expect(r.firstRun).toBe(false);
    expect(r.previousAppVersion).toBeNull();
    const b = r.backupDir!;
    expect(readFileSync(join(b, 'studio', 'projects', 'p1', 'preset.json'), 'utf8')).toBe('{"Name":"Minha campanha"}');
    expect(readFileSync(join(b, 'studio', 'projects', 'p1', 'media', 'background.png'), 'utf8')).toBe('png');
    expect(readFileSync(join(b, 'extra', 'secrets.bin'), 'utf8')).toBe('cifrado');
    expect(read(join(b, 'backup.json'))).toMatchObject({ fromAppVersion: null, toAppVersion: '0.3.0-alpha.1', extra: ['secrets.bin'] });
    // Dados originais intactos.
    expect(readFileSync(join(t.root, 'app-settings.json'), 'utf8')).toBe('{"locale":"en","futuro":true}');
    expect(readFileSync(join(t.root, 'projects', 'p1', 'preset.json'), 'utf8')).toBe('{"Name":"Minha campanha"}');
  });

  it('mesma versão: sem backup; versão nova do app: backup', async () => {
    const t = setup();
    seed(t.root);
    await prepareDataDir(t.root, { appVersion: '0.3.0-alpha.1', backupsDir: t.backupsDir, now });
    const again = await prepareDataDir(t.root, { appVersion: '0.3.0-alpha.1', backupsDir: t.backupsDir, now });
    expect(again.backupDir).toBeNull();
    const upd = await prepareDataDir(t.root, { appVersion: '0.3.0-alpha.2', backupsDir: t.backupsDir, now });
    expect(upd.previousAppVersion).toBe('0.3.0-alpha.1');
    expect(upd.backupDir).toMatch(/v0\.3\.0-alpha\.1$/);
    expect(readdirSync(t.backupsDir)).toHaveLength(2);
    expect(read(join(t.root, 'data-version.json')).lastAppVersion).toBe('0.3.0-alpha.2');
  });

  it('recusa dados de uma versão mais nova (downgrade) sem alterar nada', async () => {
    const t = setup();
    seed(t.root);
    writeFileSync(join(t.root, 'data-version.json'), JSON.stringify({ dataVersion: 7, lastAppVersion: '2.0.0', updatedAt: 'x' }));
    await expect(prepareDataDir(t.root, { appVersion: '0.3.0-alpha.1', backupsDir: t.backupsDir, now })).rejects.toBeInstanceOf(DataTooNewError);
    expect(read(join(t.root, 'data-version.json')).dataVersion).toBe(7);
    expect(existsSync(t.backupsDir)).toBe(false);
  });

  it('roda migrações em ordem e restaura o backup quando uma falha', async () => {
    const t = setup();
    seed(t.root);
    const ok: Migration[] = [
      { to: 3, description: 'b', run: async (root) => writeFileSync(join(root, 'm3.txt'), readFileSync(join(root, 'm2.txt'), 'utf8') + '3') },
      { to: 2, description: 'a', run: async (root) => writeFileSync(join(root, 'm2.txt'), '2') },
    ];
    const r = await prepareDataDir(t.root, { appVersion: '1.0.0', backupsDir: t.backupsDir, migrations: ok, dataVersion: 3, now });
    expect(r.migratedTo).toEqual([2, 3]);
    expect(readFileSync(join(t.root, 'm3.txt'), 'utf8')).toBe('23');
    expect(read(join(t.root, 'data-version.json')).dataVersion).toBe(3);

    const t2 = setup();
    seed(t2.root);
    const bad: Migration[] = [
      {
        to: 2,
        description: 'quebra no meio',
        run: async (root) => {
          writeFileSync(join(root, 'projects', 'p1', 'preset.json'), 'CORROMPIDO');
          throw new Error('falhou');
        },
      },
    ];
    await expect(prepareDataDir(t2.root, { appVersion: '1.0.0', backupsDir: t2.backupsDir, migrations: bad, dataVersion: 2, now })).rejects.toBeInstanceOf(MigrationError);
    expect(readFileSync(join(t2.root, 'projects', 'p1', 'preset.json'), 'utf8')).toBe('{"Name":"Minha campanha"}');
    expect(existsSync(join(t2.root, 'data-version.json'))).toBe(false);
  });

  it('mantém só os 5 backups mais recentes e ignora pastas que não são backups', async () => {
    const t = setup();
    seed(t.root);
    for (let i = 1; i <= 7; i++) await prepareDataDir(t.root, { appVersion: `0.3.0-alpha.${i}`, backupsDir: t.backupsDir, now });
    mkdirSync(join(t.backupsDir, 'minha-pasta'));
    await pruneBackups(t.backupsDir, 5);
    const left = readdirSync(t.backupsDir).sort();
    expect(left).toHaveLength(6);
    expect(left).toContain('minha-pasta');
    expect(left.some((n) => n.endsWith('-v0.3.0-alpha.6'))).toBe(true);
    expect(left.some((n) => n.endsWith('-vlegacy'))).toBe(false);
  });

  it('não aceita a pasta de backups dentro da pasta de dados', async () => {
    const t = setup();
    await expect(prepareDataDir(t.root, { appVersion: '1.0.0', backupsDir: join(t.root, 'backups') })).rejects.toThrow();
  });
});

describe('Studio: preferências de atualização', () => {
  it('grava sem perder campos desconhecidos nem o idioma, e faz backup ao abrir uma versão nova', async () => {
    const t = setup();
    seed(t.root);
    const guard = { appVersion: '0.3.0-alpha.1', backupsDir: t.backupsDir };
    const s = await Studio.open(t.root, { dataGuard: guard });
    expect(s.dataReport?.backupDir).toBeTruthy();
    expect(s.appSettings().updates.checkOnStartup).toBe(true);
    await s.setUpdatePrefs({ skippedVersion: '0.3.0-alpha.2' });
    await s.setUpdatePrefs({ checkOnStartup: false });
    const saved = read(join(t.root, 'app-settings.json'));
    expect(saved).toMatchObject({ locale: 'en', futuro: true, updates: { checkOnStartup: false, skippedVersion: '0.3.0-alpha.2' } });
    const reopened = await Studio.open(t.root, { dataGuard: guard });
    expect(reopened.dataReport?.backupDir).toBeNull();
    expect(reopened.appSettings().updates).toMatchObject({ checkOnStartup: false, skippedVersion: '0.3.0-alpha.2' });
  });
});
