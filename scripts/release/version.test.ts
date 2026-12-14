import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateUpdateKeyPair, signUpdate, verifyUpdateSignature } from '../../packages/services/src/update/signature.ts';
import { isValidSemver } from '../../packages/services/src/update/semver.ts';
import { ROOT, changelogSection, latestYmlExe, latestYmlVersion, readVersions, withSignatureAndNotes } from './lib.ts';

describe('versão centralizada', () => {
  const versions = readVersions();
  const root = versions['package.json']!;

  it('todos os package.json têm a versão da raiz, em semver', () => {
    expect(isValidSemver(root)).toBe(true);
    for (const [file, v] of Object.entries(versions)) expect(v, file).toBe(root);
  });

  it('o CHANGELOG tem a seção da versão atual', () => {
    expect(changelogSection(readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8'), root)).toBeTruthy();
  });

  it('o feed do electron-builder aponta para o mesmo repositório que o app mostra', () => {
    const yml = readFileSync(join(ROOT, 'apps/desktop/electron-builder.yml'), 'utf8');
    // Lido como texto: o desktop compila em outro tsconfig (CommonJS).
    const shared = readFileSync(join(ROOT, 'apps/desktop/src/shared/update.ts'), 'utf8');
    const RELEASES_OWNER = /RELEASES_OWNER = '([^']+)'/.exec(shared)![1];
    const RELEASES_REPO = /RELEASES_REPO = '([^']+)'/.exec(shared)![1];
    expect(yml).toMatch(new RegExp(`owner:\\s*${RELEASES_OWNER}\\b`));
    expect(yml).toMatch(new RegExp(`repo:\\s*${RELEASES_REPO}\\b`));
  });

  it('nenhum token ou chave privada no código do app', () => {
    const files = ['apps/desktop/src/main/index.ts', 'apps/desktop/src/main/update/updater.ts', 'apps/desktop/src/main/update/publicKey.ts', 'apps/desktop/electron-builder.yml'];
    for (const f of files) {
      const t = readFileSync(join(ROOT, f), 'utf8');
      expect(t, f).not.toMatch(/gh[pousr]_[A-Za-z0-9]{20,}|github_pat_|GH_TOKEN\s*[:=]|PRIVATE KEY|MC4CAQAwBQYDK2Vw/);
    }
  });
});

describe('CHANGELOG e latest.yml', () => {
  const changelog = '# Changelog\n\n## [1.1.0-alpha.2] - 2026-12-13\n\n- Dois\n- Linha: com dois-pontos\n\n## [1.1.0-alpha.1] - 2026-12-12\n- Um\n';

  it('extrai só a seção da versão', () => {
    expect(changelogSection(changelog, '1.1.0-alpha.2')).toBe('- Dois\n- Linha: com dois-pontos');
    expect(changelogSection(changelog, '1.1.0-alpha.1')).toBe('- Um');
    expect(changelogSection(changelog, '1.1.0')).toBeNull();
  });

  const yml = [
    'version: 1.1.0-alpha.2',
    'files:',
    '  - url: YARG-Career-Studio-Setup-1.1.0-alpha.2.exe',
    '    sha512: AbC+/123==',
    '    size: 123',
    'path: YARG-Career-Studio-Setup-1.1.0-alpha.2.exe',
    'sha512: AbC+/123==',
    "releaseDate: '2026-12-13T00:00:00.000Z'",
    '',
  ].join('\n');

  it('lê instalador e versão do latest.yml', () => {
    expect(latestYmlExe(yml)).toEqual({ url: 'YARG-Career-Studio-Setup-1.1.0-alpha.2.exe', sha512: 'AbC+/123==' });
    expect(latestYmlVersion(yml)).toBe('1.1.0-alpha.2');
  });

  it('acrescenta assinatura e notas (bloco literal) e substitui as anteriores', () => {
    const once = withSignatureAndNotes(yml, 'SIG1', changelogSection(changelog, '1.1.0-alpha.2'));
    expect(once).toContain('ycsSignature: SIG1\nreleaseNotes: |-\n  - Dois\n  - Linha: com dois-pontos\n');
    const twice = withSignatureAndNotes(once, 'SIG2', 'Outra');
    expect(twice).not.toContain('SIG1');
    expect(twice).not.toContain('Dois');
    expect(twice.match(/ycsSignature/g)).toHaveLength(1);
    expect(twice).toContain("releaseDate: '2026-12-13T00:00:00.000Z'\nycsSignature: SIG2\nreleaseNotes: |-\n  Outra\n");
  });

  it('assinatura do workflow confere com a verificação do app', () => {
    const keys = generateUpdateKeyPair();
    const exe = latestYmlExe(yml)!;
    const sig = signUpdate(keys.privateKey, { file: exe.url, version: '1.1.0-alpha.2', sha512: exe.sha512 });
    expect(verifyUpdateSignature(keys.publicKey, { file: exe.url, version: '1.1.0-alpha.2', sha512: exe.sha512 }, sig)).toBe(true);
  });
});
