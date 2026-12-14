import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { channelOf, compareSemver, isValidSemver } from './semver.ts';
import { checkDownloadedUpdate, generateUpdateKeyPair, sha512File, signUpdate, verifyUpdateSignature } from './signature.ts';
import { notesToText, releaseNotesText } from './notes.ts';
import { DEFAULT_UPDATE_PREFS, normalizeUpdatePrefs, pendingInstallOutcome, shouldOfferUpdate } from './policy.ts';

describe('semver', () => {
  it('ordena release, pré-release e identificadores numéricos', () => {
    const sorted = ['0.3.0', '0.3.0-alpha.10', '0.2.0-alpha', '0.3.0-alpha.2', '0.3.0-beta.1', '1.0.0', '0.3.0-alpha.1', '0.10.0'];
    sorted.sort(compareSemver);
    expect(sorted).toEqual(['0.2.0-alpha', '0.3.0-alpha.1', '0.3.0-alpha.2', '0.3.0-alpha.10', '0.3.0-beta.1', '0.3.0', '0.10.0', '1.0.0']);
    expect(compareSemver('v1.2.3', '1.2.3')).toBe(0);
  });
  it('valida e identifica o canal', () => {
    expect(isValidSemver('0.3.0-alpha.1')).toBe(true);
    expect(isValidSemver('0.3')).toBe(false);
    expect(isValidSemver('01.0.0')).toBe(false);
    expect(channelOf('0.3.0-alpha.1')).toBe('alpha');
    expect(channelOf('1.0.0-beta.2')).toBe('beta');
    expect(channelOf('1.0.0-rc.1')).toBe('rc');
    expect(channelOf('1.0.0')).toBe('stable');
  });
});

describe('assinatura Ed25519', () => {
  const keys = generateUpdateKeyPair();
  const u = { file: 'YARG-Career-Studio-Setup-0.3.0-alpha.2.exe', version: '0.3.0-alpha.2', sha512: 'abc==' };

  it('aceita a assinatura certa e recusa adulterações', () => {
    const sig = signUpdate(keys.privateKey, u);
    expect(verifyUpdateSignature(keys.publicKey, u, sig)).toBe(true);
    expect(verifyUpdateSignature(keys.publicKey, { ...u, version: '0.3.0-alpha.3' }, sig)).toBe(false);
    expect(verifyUpdateSignature(keys.publicKey, { ...u, sha512: 'abd==' }, sig)).toBe(false);
    expect(verifyUpdateSignature(keys.publicKey, { ...u, file: 'outro.exe' }, sig)).toBe(false);
    expect(verifyUpdateSignature(generateUpdateKeyPair().publicKey, u, sig)).toBe(false);
    expect(verifyUpdateSignature('lixo', u, sig)).toBe(false);
    expect(verifyUpdateSignature(keys.publicKey, u, '')).toBe(false);
  });

  it('confere o arquivo baixado: hash e assinatura', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ycs-upd-'));
    const file = join(dir, 'setup.exe');
    writeFileSync(file, 'instalador de teste');
    const sha512 = await sha512File(file);
    const signed = { file: 'setup.exe', version: '1.0.0', sha512 };
    const signature = signUpdate(keys.privateKey, signed);
    const base = { publicKey: keys.publicKey, filePath: file, file: 'setup.exe', version: '1.0.0', expectedSha512: sha512 };
    expect(await checkDownloadedUpdate({ ...base, signature })).toEqual({ ok: true });
    expect(await checkDownloadedUpdate({ ...base, signature: undefined })).toEqual({ ok: false, reason: 'no-signature' });
    expect(await checkDownloadedUpdate({ ...base, publicKey: '', signature })).toEqual({ ok: false, reason: 'no-key' });
    expect(await checkDownloadedUpdate({ ...base, version: '1.0.1', signature })).toEqual({ ok: false, reason: 'bad-signature' });
    writeFileSync(file, 'instalador ADULTERADO');
    expect(await checkDownloadedUpdate({ ...base, signature })).toEqual({ ok: false, reason: 'hash-mismatch' });
  });
});

describe('notas da versão', () => {
  it('HTML vira texto puro, sem tags nem scripts', () => {
    const t = notesToText('<h2>Novidades</h2><ul><li>Atualização <b>automática</b></li><li>A &amp; B &lt;ok&gt;</li></ul><script>alert(1)</script><img src=x onerror=alert(1)>');
    expect(t).toBe('Novidades\n\n• Atualização automática\n• A & B <ok>');
    expect(t).not.toMatch(/<(b|li|img|h2|script)\b|alert|onerror/i);
  });
  it('markdown vira texto e listas viram marcadores', () => {
    expect(notesToText('### Corrigido\n- **Busca** de artista\n* `ycs` ok')).toBe('Corrigido\n• Busca de artista\n• ycs ok');
  });
  it('changelog completo: só versões mais novas que a atual', () => {
    const notes = [
      { version: '0.3.0-alpha.3', note: '<p>três</p>' },
      { version: '0.3.0-alpha.2', note: '<p>dois</p>' },
      { version: '0.3.0-alpha.1', note: '<p>um</p>' },
    ];
    const t = releaseNotesText(notes, '0.3.0-alpha.1');
    expect(t).toContain('três');
    expect(t).toContain('dois');
    expect(t).not.toContain('um');
    expect(releaseNotesText(null, '1.0.0')).toBe('');
  });
});

describe('regras de atualização', () => {
  it('oferece só versões mais novas e respeita "pular" na verificação automática', () => {
    const prefs = { ...DEFAULT_UPDATE_PREFS, skippedVersion: '0.3.0-alpha.2' };
    expect(shouldOfferUpdate('0.3.0-alpha.1', '0.3.0-alpha.2', DEFAULT_UPDATE_PREFS, false)).toBe(true);
    expect(shouldOfferUpdate('0.3.0-alpha.1', '0.3.0-alpha.2', prefs, false)).toBe(false);
    expect(shouldOfferUpdate('0.3.0-alpha.1', '0.3.0-alpha.2', prefs, true)).toBe(true);
    expect(shouldOfferUpdate('0.3.0-alpha.1', '0.3.0-alpha.3', prefs, false)).toBe(true);
    expect(shouldOfferUpdate('0.3.0-alpha.2', '0.3.0-alpha.1', DEFAULT_UPDATE_PREFS, true)).toBe(false);
    expect(shouldOfferUpdate('0.3.0', '0.3.0', DEFAULT_UPDATE_PREFS, true)).toBe(false);
  });
  it('lê preferências de forma tolerante', () => {
    expect(normalizeUpdatePrefs(undefined)).toEqual(DEFAULT_UPDATE_PREFS);
    expect(normalizeUpdatePrefs({ checkOnStartup: 'sim', skippedVersion: 'x', pendingInstall: { version: 1 } })).toEqual(DEFAULT_UPDATE_PREFS);
    expect(normalizeUpdatePrefs({ checkOnStartup: false, skippedVersion: '1.0.0', futuro: 1 })).toEqual({ ...DEFAULT_UPDATE_PREFS, checkOnStartup: false, skippedVersion: '1.0.0' });
  });
  it('detecta instalação pendente concluída ou falha', () => {
    const p = (version: string) => ({ ...DEFAULT_UPDATE_PREFS, pendingInstall: { version, from: '0.3.0-alpha.1', at: 'x' } });
    expect(pendingInstallOutcome('0.3.0-alpha.2', p('0.3.0-alpha.2'))).toBe('installed');
    expect(pendingInstallOutcome('0.3.0-alpha.1', p('0.3.0-alpha.2'))).toBe('failed');
    expect(pendingInstallOutcome('0.3.0-alpha.1', DEFAULT_UPDATE_PREFS)).toBe('none');
  });
});
